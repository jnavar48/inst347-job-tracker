// board.js - the tracker board
// Loads the user's cards from GET /api/applications and saves moves
// with PATCH /api/applications/{id}. 

import { api, showUserName } from "./api.js";

const STATUSES = ["Saved", "Applied", "Interviewing", "Offer", "Rejected"];

// A message line above the board for loading / empty / error states
const board = document.querySelector(".board");
const message = document.createElement("p");
message.id = "board-message";
message.style.padding = "0 16px";
board.before(message);

function showMessage(text, isError = false) {
  message.textContent = text;
  message.style.color = isError ? "#b91c1c" : "#374151";
  message.hidden = !text;
}

async function loadCards() {
  showMessage("Loading your board...");
  try {
    const cards = await api("/applications");
    renderBoard(cards);
    showMessage(cards.length ? "" : "Your board is empty. Save a job from the Jobs page to get started.");
  } catch (err) {
    console.error(err);
    renderBoard([]);
    showMessage("There was a problem loading your board. Please try again later.", true);
  }
}

function renderBoard(cards) {
  document.querySelectorAll(".cards").forEach((c) => (c.innerHTML = ""));
  for (const card of cards) {
    const column = document.querySelector(`.column[data-status="${card.status}"] .cards`);
    if (column) {
      column.appendChild(makeCard(card));
    } else {
      console.warn("Card has an unknown status:", card);
    }
  }
}

function makeCard(card) {
  const el = document.createElement("div");
  el.className = "card";
  el.draggable = true;
  el.dataset.id = card.app_id;
  el.innerHTML = `
    <div class="title"></div>
    <div class="company"></div>
    <select aria-label="Change status">
      ${STATUSES.map((s) => `<option ${s === card.status ? "selected" : ""}>${s}</option>`).join("")}
    </select>`;
  // textContent keeps job text from being run as HTML
  el.querySelector(".title").textContent = card.title;
  el.querySelector(".company").textContent = card.company;

  el.addEventListener("dragstart", (e) => e.dataTransfer.setData("text/plain", String(card.app_id)));
  el.querySelector("select").addEventListener("change", (e) => moveCard(card.app_id, e.target.value));
  return el;
}

async function moveCard(appId, newStatus) {
  try {
    await api(`/applications/${appId}`, {
      method: "PATCH",
      body: JSON.stringify({ status: newStatus })
    });
  } catch (err) {
    console.error(err);
    alert("Couldn't save that move. Please try again.");
  }
  loadCards();
}

// Make each column a drop target
document.querySelectorAll(".column").forEach((column) => {
  column.addEventListener("dragover", (e) => {
    e.preventDefault();
    column.classList.add("drag-over");
  });
  column.addEventListener("dragleave", () => column.classList.remove("drag-over"));
  column.addEventListener("drop", (e) => {
    e.preventDefault();
    column.classList.remove("drag-over");
    const appId = e.dataTransfer.getData("text/plain");
    if (appId) moveCard(appId, column.dataset.status);
  });
});

showUserName();
loadCards();
