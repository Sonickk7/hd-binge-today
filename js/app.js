// HD Binge Today - JavaScript
// Uses the TVmaze API:
//   1) Search:   GET https://api.tvmaze.com/search/shows?q=QUERY
//   2) Episodes: GET https://api.tvmaze.com/shows/ID/episodes

const API_URL = "https://api.tvmaze.com";

// Small grey picture used when a show has no image (or the image fails to load)
const PLACEHOLDER_IMAGE =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="210" height="295">' +
    '<rect width="100%" height="100%" fill="#dfe3e8"/>' +
    '<text x="50%" y="50%" text-anchor="middle" fill="#5b6573" font-family="sans-serif" font-size="16">No image</text>' +
    '</svg>'
  );

// ----- State (the data the app keeps track of) -----
let currentShow = null;      // the show the user selected
let episodes = [];           // episodes for the selected show
let seasonStats = {};        // { 1: {count, minutes, missing}, 2: {...} }
let lastAction = null;       // function to run again when the user clicks Retry
let searchCounter = 0;       // used to ignore old search responses
let episodeCounter = 0;      // used to ignore old episode responses

// ----- Page elements -----
const searchForm = document.getElementById("search-form");
const searchInput = document.getElementById("search-input");
const statusBox = document.getElementById("status");
const errorBox = document.getElementById("error-box");
const errorText = document.getElementById("error-text");
const retryBtn = document.getElementById("retry-btn");
const resultsSection = document.getElementById("results-section");
const resultsList = document.getElementById("results-list");
const detailsSection = document.getElementById("details-section");
const showImage = document.getElementById("show-image");
const showTitle = document.getElementById("show-title");
const showMeta = document.getElementById("show-meta");
const showSummary = document.getElementById("show-summary");
const seasonSelect = document.getElementById("season-select");
const hoursInput = document.getElementById("hours-input");
const statEpisodes = document.getElementById("stat-episodes");
const statRuntime = document.getElementById("stat-runtime");
const statNights = document.getElementById("stat-nights");
const runtimeNote = document.getElementById("runtime-note");
const canvas = document.getElementById("season-chart");
const chartText = document.getElementById("chart-text");
const episodeList = document.getElementById("episode-list");

// ----- Helper functions for messages -----
function showStatus(message) {
  errorBox.classList.add("d-none");
  statusBox.textContent = message;
  statusBox.classList.remove("d-none");
}

function hideStatus() {
  statusBox.classList.add("d-none");
}

function showError(message, retryFunction) {
  hideStatus();
  errorText.textContent = message;
  lastAction = retryFunction;
  errorBox.classList.remove("d-none");
}

function hideError() {
  errorBox.classList.add("d-none");
}

// TVmaze descriptions contain HTML tags like <p> and <b>.
// This turns them into plain text so we can show them safely.
function toPlainText(html) {
  if (!html) {
    return "No description available.";
  }
  const doc = new DOMParser().parseFromString(html, "text/html");
  return doc.body.textContent;
}

function getYear(show) {
  return show.premiered ? show.premiered.slice(0, 4) : "Year unknown";
}

function getDetails(show) {
  const language = show.language || "Language unknown";
  const genres = show.genres && show.genres.length > 0 ? show.genres.join(", ") : "No genre listed";
  return getYear(show) + " | " + language + " | " + genres;
}

// ================= STEP 1: SEARCH =================

searchForm.addEventListener("submit", function (event) {
  event.preventDefault(); // stop the page from reloading
  const query = searchInput.value.trim();

  if (query === "") {
    resultsSection.classList.add("d-none");
    showStatus("Please type a show title before searching.");
    searchInput.focus();
    return;
  }
  searchShows(query);
});

async function searchShows(query) {
  const thisSearch = ++searchCounter;
  hideError();
  resultsSection.classList.add("d-none");
  resultsList.innerHTML = "";
  showStatus("Searching for \"" + query + "\"...");

  try {
    const response = await fetch(API_URL + "/search/shows?q=" + encodeURIComponent(query));
    if (!response.ok) {
      throw new Error("Status " + response.status);
    }
    const data = await response.json();

    // If the user searched again while we were waiting, ignore this old answer
    if (thisSearch !== searchCounter) {
      return;
    }

    hideStatus();
    if (data.length === 0) {
      showStatus("No shows found for \"" + query + "\". Check the spelling or try another title.");
      return;
    }
    displayResults(data);
  } catch (error) {
    if (thisSearch !== searchCounter) {
      return;
    }
    showError("Could not search for shows. Check your internet connection and try again.", function () {
      searchShows(query);
    });
  }
}

function displayResults(data) {
  resultsList.innerHTML = "";

  data.forEach(function (item) {
    const show = item.show;

    const li = document.createElement("li");
    li.className = "list-group-item p-0";

    // A button so it works with the mouse AND the keyboard (Tab + Enter)
    const button = document.createElement("button");
    button.type = "button";
    button.className = "list-group-item list-group-item-action border-0";

    const title = document.createElement("div");
    title.className = "result-title";
    title.textContent = show.name;

    const details = document.createElement("div");
    details.className = "result-details";
    details.textContent = getDetails(show);

    button.appendChild(title);
    button.appendChild(details);
    button.addEventListener("click", function () {
      selectShow(show);
    });

    li.appendChild(button);
    resultsList.appendChild(li);
  });

  resultsSection.classList.remove("d-none");
}

// ================= STEP 2: SELECT A SHOW =================

function selectShow(show) {
  currentShow = show;
  showShowDetails(show);
  loadEpisodes(show);
}

function showShowDetails(show) {
  detailsSection.classList.remove("d-none");
  showTitle.textContent = show.name;
  showMeta.textContent = getDetails(show);
  showSummary.textContent = toPlainText(show.summary);

  // Missing image handling
  if (show.image && show.image.medium) {
    showImage.src = show.image.medium;
    showImage.alt = "Poster for " + show.name;
  } else {
    showImage.src = PLACEHOLDER_IMAGE;
    showImage.alt = "No poster available for " + show.name;
  }
  showImage.onerror = function () {
    showImage.onerror = null;
    showImage.src = PLACEHOLDER_IMAGE;
  };

  // Clear the old show's planner while the new one loads
  episodes = [];
  seasonSelect.innerHTML = "";
  episodeList.innerHTML = "";
  chartText.innerHTML = "";
  statEpisodes.textContent = "";
  statRuntime.textContent = "";
  statNights.textContent = "";
  runtimeNote.textContent = "";
  clearCanvas();
}

async function loadEpisodes(show) {
  const thisRequest = ++episodeCounter;
  hideError();
  showStatus("Loading episodes for " + show.name + "...");

  try {
    const response = await fetch(API_URL + "/shows/" + show.id + "/episodes");
    if (!response.ok) {
      throw new Error("Status " + response.status);
    }
    const data = await response.json();

    // Make sure this answer still belongs to the selected show
    if (thisRequest !== episodeCounter || !currentShow || currentShow.id !== show.id) {
      return;
    }

    hideStatus();
    episodes = data;

    if (episodes.length === 0) {
      showStatus("TVmaze has no episodes listed for " + show.name + " yet.");
      return;
    }

    buildSeasonStats();
    fillSeasonSelect();
    updatePlanner();
    showTitle.focus(); // move keyboard focus to the new show
  } catch (error) {
    if (thisRequest !== episodeCounter) {
      return;
    }
    showError("Could not load episodes for " + show.name + ". Please try again.", function () {
      loadEpisodes(show);
    });
  }
}

// ================= MY FEATURE: SEASON PLANNER =================

// Count episodes and add up runtime for each season
function buildSeasonStats() {
  seasonStats = {};
  episodes.forEach(function (ep) {
    const season = ep.season;
    if (!seasonStats[season]) {
      seasonStats[season] = { count: 0, minutes: 0, missing: 0 };
    }
    seasonStats[season].count++;
    if (ep.runtime) {
      seasonStats[season].minutes += ep.runtime;
    } else {
      seasonStats[season].missing++; // runtime is null for some episodes
    }
  });
}

function fillSeasonSelect() {
  seasonSelect.innerHTML = "";

  const all = document.createElement("option");
  all.value = "all";
  all.textContent = "All seasons";
  seasonSelect.appendChild(all);

  Object.keys(seasonStats).forEach(function (season) {
    const option = document.createElement("option");
    option.value = season;
    option.textContent = "Season " + season;
    seasonSelect.appendChild(option);
  });
}

function formatTime(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours + " hr " + minutes + " min";
}

// Runs every time the season or the hours-per-night changes
function updatePlanner() {
  if (episodes.length === 0) {
    return; // nothing loaded yet
  }
  const selected = seasonSelect.value;

  // Work out which episodes to use
  let chosen = episodes;
  if (selected !== "all") {
    chosen = episodes.filter(function (ep) {
      return String(ep.season) === selected;
    });
  }

  // Calculate the total runtime
  let totalMinutes = 0;
  let missing = 0;
  chosen.forEach(function (ep) {
    if (ep.runtime) {
      totalMinutes += ep.runtime;
    } else {
      missing++;
    }
  });

  // Nights needed = total time / time per night (rounded up)
  const hoursPerNight = parseFloat(hoursInput.value);
  let nightsText = "Enter hours per night";
  if (hoursPerNight > 0) {
    nightsText = Math.ceil(totalMinutes / (hoursPerNight * 60)) + " night(s)";
  }

  statEpisodes.textContent = chosen.length;
  statRuntime.textContent = formatTime(totalMinutes);
  statNights.textContent = nightsText;

  if (missing > 0) {
    runtimeNote.textContent = missing + " episode(s) have no runtime listed, so they are not counted in the total.";
  } else {
    runtimeNote.textContent = "";
  }

  displayEpisodes(chosen);
  drawChart(selected);
  updateChartText(selected);
}

function displayEpisodes(list) {
  episodeList.innerHTML = "";

  list.forEach(function (ep) {
    const li = document.createElement("li");
    li.className = "list-group-item";

    const name = ep.name || "Untitled episode";
    const runtime = ep.runtime ? ep.runtime + " min" : "Runtime unknown";
    const date = ep.airdate ? ep.airdate : "Air date unknown";
    li.textContent = "S" + ep.season + "E" + (ep.number || "?") + " - " + name + " (" + runtime + ", " + date + ")";

    episodeList.appendChild(li);
  });
}

seasonSelect.addEventListener("change", updatePlanner);
hoursInput.addEventListener("input", updatePlanner);

// ================= CANVAS GRAPHIC =================

function clearCanvas() {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

// Draws one bar for each season (episode count)
function drawChart(selected) {
  const seasons = Object.keys(seasonStats);
  if (seasons.length === 0) {
    return;
  }

  // Match the canvas size to the space on screen
  canvas.width = canvas.parentElement.clientWidth || 600;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const left = 10;
  const top = 25;
  const bottom = 30;
  const chartHeight = canvas.height - top - bottom;
  const slot = (canvas.width - left * 2) / seasons.length; // space for each bar
  const barWidth = slot * 0.7;

  let maxCount = 0;
  seasons.forEach(function (s) {
    if (seasonStats[s].count > maxCount) {
      maxCount = seasonStats[s].count;
    }
  });

  ctx.font = "12px sans-serif";
  ctx.textAlign = "center";

  seasons.forEach(function (s, i) {
    const count = seasonStats[s].count;
    const barHeight = (count / maxCount) * chartHeight;
    const x = left + i * slot + (slot - barWidth) / 2;
    const y = top + chartHeight - barHeight;

    // Selected season (or all seasons) is blue, the others are grey
    const isSelected = selected === "all" || selected === s;
    ctx.fillStyle = isSelected ? "#f5c542" : "#6e5a5f";
    ctx.fillRect(x, y, barWidth, barHeight);

    ctx.fillStyle = "#fdf3d8";
    if (slot >= 22) {
      ctx.fillText(count, x + barWidth / 2, y - 5); // episode count above bar
    }
    ctx.fillText(s, x + barWidth / 2, canvas.height - 10); // season number below bar
  });

  canvas.setAttribute(
    "aria-label",
    "Bar chart of episodes per season for " + currentShow.name + ". See the text version below."
  );
}

// Text equivalent of the chart (for screen readers and anyone who prefers text)
function updateChartText(selected) {
  chartText.innerHTML = "";
  Object.keys(seasonStats).forEach(function (s) {
    const li = document.createElement("li");
    li.textContent = "Season " + s + ": " + seasonStats[s].count + " episode(s), " + formatTime(seasonStats[s].minutes);
    if (selected === s) {
      li.className = "chart-selected";
    }
    chartText.appendChild(li);
  });
}

// ================= RETRY + RESIZE =================

retryBtn.addEventListener("click", function () {
  if (lastAction) {
    lastAction();
  }
});

// Redraw the chart if the window size changes (e.g. phone rotated)
window.addEventListener("resize", function () {
  if (episodes.length > 0) {
    drawChart(seasonSelect.value);
  }
});
