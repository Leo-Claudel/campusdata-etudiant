"use strict";

// Zone de message commune : succès, attente et erreurs.
const message = document.querySelector("#message");
let currentDataset = null;
let followId = 0; // numéro du suivi en cours : un nouveau suivi (ou une suppression) arrête l'ancien

// Appeler l'API et renvoyer le JSON, ou lever une Error avec un message lisible.
async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new Error("Serveur injoignable : vérifiez que l'API est démarrée.");
  }
  if (response.status === 204) return null; // suppression : pas de corps
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null; // réponse non JSON (ex. page d'erreur de Nginx)
  }
  if (!response.ok) {
    let detail = body && body.detail;
    if (Array.isArray(detail)) detail = detail.map((d) => d.msg).join(" ; "); // erreurs 422
    throw new Error(`Erreur ${response.status} : ${detail || response.statusText}`);
  }
  return body;
}

// Créer une cellule <td> avec du texte (jamais de HTML).
function cell(text) {
  const td = document.createElement("td");
  td.textContent = text ?? "-";
  return td;
}

// Afficher la liste des jeux. textContent : un nom contenant <b> reste du texte.
function renderDatasets(datasets) {
  const list = document.querySelector("#datasets");
  list.replaceChildren();
  if (datasets.length === 0) {
    const empty = document.createElement("li");
    empty.textContent = "Aucun jeu de données pour l'instant.";
    list.append(empty);
    return;
  }
  for (const dataset of datasets) {
    const item = document.createElement("li");
    const open = document.createElement("button");
    open.type = "button";
    open.textContent = `${dataset.name} (${dataset.measurement_count} mesures)`;
    open.addEventListener("click", () => openDataset(dataset));

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Supprimer";
    remove.addEventListener("click", () => deleteDataset(dataset));

    item.append(open, " ", remove);
    list.append(item);
  }
}

async function loadDatasets() {
  const list = document.querySelector("#datasets");
  list.textContent = "Chargement…"; // état « chargement », visible dans la liste
  try {
    renderDatasets(await request("/api/datasets"));
  } catch (error) {
    list.textContent = ""; // état « erreur » : on n'affiche pas une fausse liste vide
    message.textContent = error.message;
  }
}

// TODO tâche 7.5, étape 1 : demander confirmation, puis DELETE /api/datasets/{id}.
async function deleteDataset(dataset) {
  message.textContent = `Suppression de « ${dataset.name} » : à écrire (tâche 7.5).`;
}

function openDataset(dataset) {
  currentDataset = dataset;
  document.querySelector("#dataset-detail").hidden = false;
  document.querySelector("#detail-title").textContent = dataset.name;
  loadIngestions();
  loadStats();
}

// TODO tâche 7.5, étape 2 : afficher la liste des dépôts du jeu ouvert.
async function loadIngestions() {}

// TODO tâche 7.5, étape 3 : afficher le rapport de rejets d'un dépôt.
function showReport(ingestion) {}

// TODO tâche 7.5, étape 4 : relancer un dépôt failed.
async function retryIngestion(ingestion, button) {}

// TODO tâche 7.5, étape 5 : afficher le tableau des indicateurs.
async function loadStats() {}

document.querySelector("#dataset-form").addEventListener("submit", async (event) => {
  event.preventDefault(); // ne pas recharger la page
  const button = event.submitter;
  button.disabled = true; // éviter un double clic
  try {
    const dataset = await request("/api/datasets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: document.querySelector("#name").value,
        owner: document.querySelector("#owner").value,
      }),
    });
    message.textContent = `Jeu « ${dataset.name} » créé.`;
    event.target.reset();
    await loadDatasets();
  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false; // toujours réactiver, même après une erreur
  }
});

// Interroger le dépôt toutes les 2 s, au plus 60 fois, jusqu'à succeeded ou failed.
async function followIngestion(id) {
  const mine = ++followId;
  const status = document.querySelector("#ingestion-status");
  for (let attempt = 0; attempt < 60; attempt++) {
    if (mine !== followId) return null; // un autre suivi a pris le relais
    const ingestion = await request(`/api/ingestions/${id}`);
    status.textContent = `Statut : ${ingestion.status}`;
    if (ingestion.status === "succeeded") {
      status.textContent += ` - ${ingestion.rows_accepted} acceptées, ${ingestion.rows_rejected} rejetées, ${ingestion.rows_duplicate} doublons`;
      return ingestion;
    }
    if (ingestion.status === "failed") {
      status.textContent += ` - ${ingestion.error_message}`;
      return ingestion;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  status.textContent += " - pas encore traité (le worker tourne-t-il ?)";
}

document.querySelector("#upload").addEventListener("click", async (event) => {
  const file = document.querySelector("#file").files[0];
  if (!file || !currentDataset) {
    message.textContent = "Choisissez d'abord un jeu et un fichier.";
    return;
  }
  event.target.disabled = true;
  document.querySelector("#ingestion-status").textContent = "Envoi du fichier…";
  try {
    const url = `/api/datasets/${currentDataset.id}/ingestions?filename=${encodeURIComponent(file.name)}`;
    // Fixer le type : sinon certains systèmes envoient un type vide (refusé en 415).
    const ingestion = await request(url, {
      method: "POST",
      headers: { "Content-Type": "text/csv" },
      body: file,
    });
    message.textContent = "Fichier reçu (202) : traitement en attente.";
    await loadIngestions(); // le nouveau dépôt apparaît tout de suite en pending
    await followIngestion(ingestion.id);
    await loadIngestions();
    await loadStats();
    await loadDatasets();
  } catch (error) {
    message.textContent = error.message;
  } finally {
    event.target.disabled = false;
  }
});

async function loadVersion() {
  try {
    document.querySelector("#version").textContent = (await request("/api/version")).version;
  } catch {
    document.querySelector("#version").textContent = "inconnue";
  }
}

loadDatasets();
loadVersion();