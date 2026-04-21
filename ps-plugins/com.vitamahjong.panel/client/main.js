/* Vita Mahjong CEP Panel — Bridge between web tool iframe and Photoshop */

var csInterface = new CSInterface();
var iframe = document.getElementById("webapp");
var loading = document.getElementById("loading");
var loadingText = document.getElementById("loading-text");
var statusDot = document.getElementById("status-dot");
var btnRefresh = document.getElementById("btn-refresh");
var btnSettings = document.getElementById("btn-settings");
var settingsOverlay = document.getElementById("settings-overlay");
var inputOrigin = document.getElementById("input-origin");
var btnSettingsSave = document.getElementById("btn-settings-save");
var btnSettingsCancel = document.getElementById("btn-settings-cancel");

var DEFAULT_ORIGIN = "http://localhost:3737";
var STORAGE_KEY = "vita-mahjong-web-origin";

function getWebOrigin() {
    try {
        var saved = localStorage.getItem(STORAGE_KEY);
        if (saved && saved.trim()) return saved.trim().replace(/\/+$/, "");
    } catch (e) {}
    return DEFAULT_ORIGIN;
}

var WEB_ORIGIN = getWebOrigin();

function applyOrigin() {
    WEB_ORIGIN = getWebOrigin();
    loadingText.textContent = "正在连接 " + WEB_ORIGIN + " …";
    iframe.style.display = "none";
    loading.style.display = "flex";
    iframe.src = WEB_ORIGIN + "?cep=1&t=" + Date.now();
    checkConnection();
}

// ── Connection check ──
function checkConnection() {
    fetch(WEB_ORIGIN, { mode: "no-cors" })
        .then(function () { setConnected(true); })
        .catch(function () { setConnected(false); });
}

function setConnected(connected) {
    statusDot.className = "dot " + (connected ? "ok" : "fail");
    if (connected && iframe.style.display === "none") {
        iframe.style.display = "block";
        loading.style.display = "none";
    }
}

// ── Settings UI ──
btnSettings.addEventListener("click", function () {
    inputOrigin.value = getWebOrigin();
    settingsOverlay.classList.remove("hidden");
    inputOrigin.focus();
    inputOrigin.select();
});

btnSettingsCancel.addEventListener("click", function () {
    settingsOverlay.classList.add("hidden");
});

settingsOverlay.addEventListener("click", function (e) {
    if (e.target === settingsOverlay) settingsOverlay.classList.add("hidden");
});

btnSettingsSave.addEventListener("click", function () {
    var val = inputOrigin.value.trim().replace(/\/+$/, "");
    if (!val) val = DEFAULT_ORIGIN;
    try { localStorage.setItem(STORAGE_KEY, val); } catch (e) {}
    settingsOverlay.classList.add("hidden");
    applyOrigin();
});

inputOrigin.addEventListener("keydown", function (e) {
    if (e.key === "Enter") btnSettingsSave.click();
    if (e.key === "Escape") btnSettingsCancel.click();
});

var presetBtns = document.querySelectorAll(".preset-btn");
for (var i = 0; i < presetBtns.length; i++) {
    presetBtns[i].addEventListener("click", function () {
        inputOrigin.value = this.getAttribute("data-url");
    });
}

// ── Init ──
loadingText.textContent = "正在连接 " + WEB_ORIGIN + " …";
iframe.src = WEB_ORIGIN + "?cep=1";
checkConnection();
setInterval(checkConnection, 8000);

iframe.addEventListener("load", function () { setConnected(true); });

btnRefresh.addEventListener("click", function () {
    iframe.src = WEB_ORIGIN + "?cep=1&t=" + Date.now();
});

// ── Message bridge: iframe ↔ Photoshop ──
window.addEventListener("message", function (event) {
    var origin = WEB_ORIGIN.replace(/\/$/, "");
    if (event.origin !== origin) return;
    var msg = event.data;
    if (!msg || !msg.type) return;

    switch (msg.type) {
        case "place-in-psd":
            placeToPSD(msg.data);
            break;
        case "import-from-psd":
            importFromPSD();
            break;
        case "get-doc-info":
            getDocInfo();
            break;
    }
});

// ── Place image(s) into PSD as Smart Objects ──
function placeToPSD(imageDataArr) {
    var fs = require("fs");
    var path = require("path");
    var os = require("os");

    var tempDir = path.join(os.tmpdir(), "vitamahjong");
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

    var images = Array.isArray(imageDataArr) ? imageDataArr : [imageDataArr];
    var placed = 0;
    var total = images.length;

    images.forEach(function (dataUrl, i) {
        var base64 = dataUrl.replace(/^data:image\/\w+;base64,/, "");
        var filename = "tile_" + Date.now() + "_" + i + ".png";
        var filePath = path.join(tempDir, filename);
        fs.writeFileSync(filePath, Buffer.from(base64, "base64"));

        var jsPath = filePath.replace(/\\/g, "/");
        var script = 'placeFileAsSmartObject("' + jsPath + '")';
        csInterface.evalScript(script, function (result) {
            placed++;
            if (placed === total) {
                sendToIframe({ type: "place-result", success: true, count: total });
            }
            setTimeout(function () {
                try { fs.unlinkSync(filePath); } catch (e) {}
            }, 3000);
        });
    });
}

// ── Import selected PSD layer into web tool ──
function importFromPSD() {
    var fs = require("fs");
    var path = require("path");
    var os = require("os");

    var tempDir = path.join(os.tmpdir(), "vitamahjong");
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

    var tempPath = path
        .join(tempDir, "import_" + Date.now() + ".png")
        .replace(/\\/g, "/");

    var script = 'exportActiveLayerAsPNG("' + tempPath + '")';
    csInterface.evalScript(script, function (result) {
        if (result && result.indexOf("OK:") === 0) {
            var localPath = tempPath.replace(/\//g, "\\");
            try {
                var data = fs.readFileSync(localPath);
                var b64 = "data:image/png;base64," + data.toString("base64");
                sendToIframe({ type: "import-result", data: b64 });
                fs.unlinkSync(localPath);
            } catch (e) {
                sendToIframe({
                    type: "import-result",
                    error: "读取导出文件失败: " + e.message,
                });
            }
        } else {
            sendToIframe({
                type: "import-result",
                error: result || "导出图层失败",
            });
        }
    });
}

// ── Get active document info ──
function getDocInfo() {
    csInterface.evalScript("getDocInfo()", function (result) {
        sendToIframe({ type: "doc-info", data: result });
    });
}

function sendToIframe(msg) {
    if (iframe.contentWindow) {
        iframe.contentWindow.postMessage(msg, "*");
    }
}
