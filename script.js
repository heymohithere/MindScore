/* ==========================================================
   Mental Health Score Prediction – frontend logic
   Talks to FastAPI: POST http://127.0.0.1:8000/predict
   ========================================================== */
"use strict";

const API_URL = "https://mindscore-0mm6.onrender.com";
const GAUGE_CIRCUMFERENCE = 2 * Math.PI * 86; // matches r="86" in index.html
const GAUGE_MAX = 10; // the model score is out of 10

/* Interpretation bands. A score is rounded to the nearest whole number
   first, so decimals such as 6.37 map into the 5–6 / 7–8 bands cleanly. */
const SCORE_BANDS = [
  { max: 2,  range: "1–2",  label: "Very low" },
  { max: 4,  range: "3–4",  label: "Below average" },
  { max: 6,  range: "5–6",  label: "Moderate" },
  { max: 8,  range: "7–8",  label: "Good" },
  { max: 10, range: "9–10", label: "Very good" }
];

/* Countries offered in the search list. "USA" and "UK" match the
   names the backend uses for its top countries. Any other value is
   grouped as "Other" by the backend. */
const COUNTRIES = [
  "India", "USA", "Canada", "Australia", "UK", "Germany", "Mexico", "Turkey", "France",
  "Argentina", "Bangladesh", "Brazil", "China", "Egypt", "Indonesia", "Iran", "Italy",
  "Japan", "Kenya", "Malaysia", "Netherlands", "Nigeria", "Pakistan", "Philippines",
  "Poland", "Russia", "Saudi Arabia", "Singapore", "South Africa", "South Korea",
  "Spain", "Sri Lanka", "Sweden", "Switzerland", "Thailand", "UAE", "Vietnam", "Other"
];

/* One entry per backend field: payload key, element id, type, bounds. */
const FIELDS = [
  { key: "Age",                     id: "age",           type: "int",    min: 10, max: 100, label: "Age" },
  { key: "Gender",                  id: "gender",        type: "select", label: "Gender" },
  { key: "Country",                 id: "country",       type: "text",   label: "Country" },
  { key: "Academic_Level",          id: "academicLevel", type: "select", label: "Academic level" },
  { key: "Most_Used_Platform",      id: "platform",      type: "select", label: "Most used platform" },
  { key: "Purpose_Of_Use",          id: "purpose",       type: "select", label: "Purpose of use" },
  { key: "Avg_Daily_Usage_Hours",   id: "usageHours",    type: "float",  min: 0, max: 24, label: "Average daily usage" },
  { key: "Daily_Unlocks",           id: "unlocks",       type: "int",    min: 0, label: "Daily unlocks" },
  { key: "Study_Hours",             id: "studyHours",    type: "float",  min: 0, max: 24, label: "Study hours" },
  { key: "Physical_Activity_Hours", id: "activityHours", type: "float",  min: 0, max: 24, label: "Physical activity hours" },
  { key: "Sleep_Hours_Per_Night",   id: "sleepHours",    type: "float",  min: 0, max: 24, label: "Sleep hours" },
  { key: "Stress_Level",            id: "stressLevel",   type: "select", label: "Stress level" }
];

/* ---------- DOM references ---------- */
const $ = (id) => document.getElementById(id);
const form = $("predictionForm");
const predictBtn = $("predictBtn");
const btnLabel = predictBtn.querySelector(".btn-label");
const errorBanner = $("errorBanner");
const resultSection = $("resultSection");
const scoreValue = $("scoreValue");
const gaugeFill = $("gaugeFill");
const verdict = $("verdict");
const scaleLegend = $("scaleLegend");

/* ---------- Setup ---------- */
function init() {
  // Fill the country search list
  $("countryList").innerHTML = COUNTRIES.map((c) => `<option value="${c}"></option>`).join("");

  // Build the interpretation legend
  scaleLegend.innerHTML = SCORE_BANDS
    .map((b, i) => `<li data-band="${i}"><strong>${b.range}</strong><span>${b.label}</span></li>`)
    .join("");

  if (window.lucide) lucide.createIcons();

  // Navbar background after scrolling
  const navbar = $("navbar");
  const onScroll = () => navbar.classList.toggle("scrolled", window.scrollY > 20);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  setupRevealOnScroll();

  form.addEventListener("submit", handleSubmit);
  $("clearBtn").addEventListener("click", resetForm);
  $("resetBtn").addEventListener("click", resetForm);
  $("predictAgainBtn").addEventListener("click", predictAgain);
  $("errorClose").addEventListener("click", hideError);

  // Clear a field's error as soon as the user edits it
  FIELDS.forEach((f) => {
    const el = $(f.id);
    el.addEventListener("input", () => setFieldError(f, ""));
    el.addEventListener("change", () => setFieldError(f, ""));
  });
}

/* Scroll-triggered reveal using IntersectionObserver */
function setupRevealOnScroll() {
  const items = document.querySelectorAll(".reveal");
  if (!("IntersectionObserver" in window)) {
    items.forEach((el) => el.classList.add("visible"));
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("visible");
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12 });
  items.forEach((el) => observer.observe(el));
}

/* ---------- Validation ---------- */
function setFieldError(field, message) {
  $(`${field.id}-error`).textContent = message;
  $(field.id).closest(".field").classList.toggle("invalid", Boolean(message));
}

/* Returns an error message for one field, or "" if valid */
function validateField(field) {
  const raw = $(field.id).value.trim();
  if (raw === "") return `${field.label} is required.`;

  if (field.type === "int" || field.type === "float") {
    const num = Number(raw);
    if (!Number.isFinite(num)) return `${field.label} must be a number.`;
    if (field.type === "int" && !Number.isInteger(num)) return `${field.label} must be a whole number.`;
    if (field.min !== undefined && num < field.min) return `${field.label} must be at least ${field.min}.`;
    if (field.max !== undefined && num > field.max) return `${field.label} must be at most ${field.max}.`;
  }
  return "";
}

function validateForm() {
  let firstInvalid = null;
  FIELDS.forEach((field) => {
    const message = validateField(field);
    setFieldError(field, message);
    if (message && !firstInvalid) firstInvalid = field;
  });
  if (firstInvalid) $(firstInvalid.id).focus();
  return !firstInvalid;
}

/* Build the JSON payload with exactly the 12 keys the backend expects.
   Grouped_Country is created by the backend, so it is not sent. */
function buildPayload() {
  const payload = {};
  FIELDS.forEach((f) => {
    const raw = $(f.id).value.trim();
    payload[f.key] = f.type === "int" || f.type === "float" ? Number(raw) : raw;
  });
  return payload;
}

/* ---------- Submit & API ---------- */
async function handleSubmit(event) {
  event.preventDefault();
  hideError();
  if (!validateForm()) {
    showError("Check your details", "Some fields are missing or invalid. Fix the highlighted fields and try again.");
    return;
  }

  setLoading(true);
  resultSection.hidden = true;

  try {
    const response = await fetch(`${API_URL}/predict`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildPayload())
    });

    if (!response.ok) {
      await handleHttpError(response);
      return;
    }

    const data = await response.json();
    const score = data.predicted_Mental_Health_Score;
    if (typeof score !== "number" || !Number.isFinite(score)) {
      showError("Unexpected response", "The server replied, but the response did not include a valid predicted_Mental_Health_Score.");
      return;
    }
    showResult(score);
  } catch (err) {
    // fetch rejects on network failure, a stopped server or a blocked request
    showError("Cannot reach the server", "Unable to connect to the prediction server. Please ensure your FastAPI backend is running at http://127.0.0.1:8000.");
  } finally {
    setLoading(false); // always stop the spinner and re-enable the button
  }
}

/* Translate HTTP error codes into friendly messages */
async function handleHttpError(response) {
  if (response.status === 422) {
    let details = "";
    try {
      const body = await response.json();
      if (Array.isArray(body.detail)) {
        details = body.detail
          .map((d) => `${(d.loc || []).slice(1).join(".") || "input"}: ${d.msg}`)
          .join("\n");
      }
    } catch (_) { /* ignore body parse problems */ }
    showError("The server rejected some values", details || "One or more values are not valid. Review your entries and try again.");
  } else if (response.status >= 500) {
    showError("Server error", "The prediction server hit an error while processing your request. Check the FastAPI terminal for details.");
  } else {
    showError("Request failed", `The server returned status ${response.status}. Please try again.`);
  }
}

/* ---------- UI state ---------- */
function setLoading(isLoading) {
  predictBtn.disabled = isLoading;
  predictBtn.classList.toggle("loading", isLoading);
  btnLabel.textContent = isLoading ? "Predicting…" : "Predict Mental Health Score";
}

function showError(title, message) {
  $("errorTitle").textContent = title;
  $("errorMessage").textContent = message;
  errorBanner.hidden = false;
  errorBanner.scrollIntoView({ behavior: "smooth", block: "center" });
}

function hideError() {
  errorBanner.hidden = true;
}

/* ---------- Result ---------- */
function getBandIndex(score) {
  const rounded = Math.round(score);
  const index = SCORE_BANDS.findIndex((b) => rounded <= b.max);
  return index === -1 ? SCORE_BANDS.length - 1 : index;
}

function showResult(score) {
  // Interpretation badge and highlighted legend item
  const bandIndex = getBandIndex(score);
  verdict.textContent = SCORE_BANDS[bandIndex].label;
  verdict.dataset.level = bandIndex;
  scaleLegend.querySelectorAll("li").forEach((li, i) => li.classList.toggle("active", i === bandIndex));

  resultSection.hidden = false;
  // Restart the gauge so it animates from empty each time
  gaugeFill.style.transition = "none";
  gaugeFill.style.strokeDashoffset = GAUGE_CIRCUMFERENCE;
  void gaugeFill.getBoundingClientRect();
  gaugeFill.style.transition = "";

  resultSection.scrollIntoView({ behavior: "smooth", block: "center" });

  const fraction = Math.min(Math.max(score / GAUGE_MAX, 0), 1);
  requestAnimationFrame(() => {
    gaugeFill.style.strokeDashoffset = GAUGE_CIRCUMFERENCE * (1 - fraction);
  });
  animateCounter(score, 1600);
}

/* Count the number up to the real score, shown with 2 decimals */
function animateCounter(target, duration) {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduceMotion) { scoreValue.textContent = target.toFixed(2); return; }

  const start = performance.now();
  const tick = (now) => {
    const t = Math.min((now - start) / duration, 1);
    const eased = 1 - Math.pow(1 - t, 3); // ease-out cubic
    scoreValue.textContent = (target * eased).toFixed(2);
    if (t < 1) requestAnimationFrame(tick);
    else scoreValue.textContent = target.toFixed(2);
  };
  requestAnimationFrame(tick);
}

/* ---------- Actions ---------- */
function predictAgain() {
  resultSection.hidden = true;
  $("predict").scrollIntoView({ behavior: "smooth" });
}

function resetForm() {
  form.reset();
  FIELDS.forEach((f) => setFieldError(f, ""));
  hideError();
  resultSection.hidden = true;
  $("predict").scrollIntoView({ behavior: "smooth" });
}

document.addEventListener("DOMContentLoaded", init);
