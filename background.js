const API_URL = "http://localhost:5000";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "siddhanttimes-analyze",
    title: "📰 Submit to SiddhantTimes Ministry",
    contexts: ["selection"],
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "siddhanttimes-analyze") return;

  const selectedText = info.selectionText?.trim();
  if (!selectedText) return;

  try {
    const response = await fetch(`${API_URL}/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: selectedText }),
    });
    const data = await response.json();

    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: showTruthOverlay,
      args: [data, selectedText.substring(0, 100)],
    });
  } catch (err) {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: showErrorOverlay,
      args: [err.message],
    });
  }
});

function showTruthOverlay(result, preview) {
  const existing = document.getElementById("siddhanttimes-overlay");
  if (existing) existing.remove();

  const isFake = result.verdict === "FAKE";
  const overlay = document.createElement("div");
  overlay.id = "siddhanttimes-overlay";
  overlay.style.cssText = `
    position: fixed; top: 20px; right: 20px; z-index: 999999;
    width: 300px; background: #f4ead0;
    border: 2px solid ${isFake ? "#8b1a1a" : "#1a4a1a"};
    font-family: 'Special Elite', 'Courier New', monospace;
    box-shadow: 4px 4px 12px rgba(0,0,0,0.3);
    animation: slideIn 0.2s ease;
  `;

  overlay.innerHTML = `
    <style>
      @import url('https://fonts.googleapis.com/css2?family=Special+Elite&display=swap');
      @keyframes slideIn { from { opacity: 0; transform: translateX(20px); } to { opacity: 1; transform: translateX(0); } }
    </style>
    <div style="background: #1a1008; padding: 8px 12px; display: flex; justify-content: space-between; align-items: center;">
      <span style="color: #f4ead0; font-size: 10px; letter-spacing: 0.2em;">THE SIDDHANTTIMES</span>
      <button onclick="this.closest('#siddhanttimes-overlay').remove()"
        style="background: none; border: none; color: #a08060; cursor: pointer; font-size: 16px; line-height: 1;">×</button>
    </div>
    <div style="padding: 12px;">
      <div style="color: ${isFake ? "#8b1a1a" : "#1a4a1a"}; font-size: 16px; font-weight: bold; letter-spacing: 0.08em; margin-bottom: 6px;">
        ${isFake ? "⚠ FABRICATION DETECTED" : "✓ VERIFIED AUTHENTIC"}
      </div>
      <div style="font-size: 10px; color: #6b5c42; letter-spacing: 0.12em; margin-bottom: 8px;">
        CONFIDENCE: ${result.confidence}% · FAKE: ${result.fake_probability}% · REAL: ${result.real_probability}%
      </div>
      <div style="font-size: 11px; color: #3a2e1e; border-top: 1px solid #dcc99a; padding-top: 8px; line-height: 1.5; font-style: italic;">
        "${preview}${preview.length >= 100 ? "..." : ""}"
      </div>
      ${result.suspicious_sentences?.length > 0 ? `
      <div style="margin-top: 8px; font-size: 9px; color: #8b1a1a; letter-spacing: 0.1em;">
        ▲ ${result.suspicious_sentences.length} SUSPICIOUS PASSAGE(S) FLAGGED
      </div>` : ""}
    </div>
  `;

  document.body.appendChild(overlay);
  setTimeout(() => overlay.remove(), 8000);
}

function showErrorOverlay(errMsg) {
  const existing = document.getElementById("siddhanttimes-overlay");
  if (existing) existing.remove();

  const overlay = document.createElement("div");
  overlay.id = "siddhanttimes-overlay";
  overlay.style.cssText = `
    position: fixed; top: 20px; right: 20px; z-index: 999999;
    width: 280px; background: #fdf5f5;
    border: 2px solid #8b1a1a;
    font-family: 'Courier New', monospace;
    box-shadow: 4px 4px 12px rgba(0,0,0,0.3);
  `;
  overlay.innerHTML = `
    <div style="background: #8b1a1a; padding: 6px 12px; display: flex; justify-content: space-between;">
      <span style="color: #f4ead0; font-size: 10px; letter-spacing: 0.16em;">MINISTRY UNREACHABLE</span>
      <button onclick="this.closest('#siddhanttimes-overlay').remove()" style="background:none;border:none;color:#f4ead0;cursor:pointer;">×</button>
    </div>
    <div style="padding: 12px; font-size: 11px; color: #8b1a1a;">${errMsg}</div>
  `;
  document.body.appendChild(overlay);
  setTimeout(() => overlay.remove(), 5000);
}
