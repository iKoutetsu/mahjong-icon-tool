/* 麻将块导出 CEP Panel — Client-side logic */

var csInterface = new CSInterface();

var btnAnalyze = document.getElementById("btn-analyze");
var analyzeResult = document.getElementById("analyze-result");
var outputDirInput = document.getElementById("output-dir");
var btnBrowse = document.getElementById("btn-browse");
var btnExportRegular = document.getElementById("btn-export-regular");
var btnExportGolden = document.getElementById("btn-export-golden");
var btnExportAll = document.getElementById("btn-export-all");
var progressEl = document.getElementById("progress");
var progressText = document.getElementById("progress-text");
var progressFill = document.getElementById("progress-fill");
var logEl = document.getElementById("log");

var analysisData = null;
var outputDir = "";

// ── Analyze PSD ──
btnAnalyze.addEventListener("click", function () {
    analyzeResult.className = "result";
    analyzeResult.textContent = "分析中…";
    csInterface.evalScript("analyzePSD()", function (raw) {
        try {
            var data = JSON.parse(raw);
            if (data.error) {
                analyzeResult.className = "result error";
                analyzeResult.textContent = "错误: " + data.error;
                return;
            }
            analysisData = data;
            var tileCount = data.tiles ? data.tiles.length : 0;
            var mappedCount = data.mapping ? Object.keys(data.mapping).length : 0;
            var goldenCount = data.goldenTiles ? data.goldenTiles.length : 0;

            analyzeResult.textContent =
                "文档: " + data.name + " (" + data.width + "×" + data.height + ")\n" +
                "牌体: " + tileCount + " 个\n" +
                "图标映射: " + mappedCount + " 组\n" +
                "金麻将: " + goldenCount + " 组";

            updateExportButtons();
        } catch (e) {
            analyzeResult.className = "result error";
            analyzeResult.textContent = "解析失败: " + raw;
        }
    });
});

// ── Browse output directory ──
btnBrowse.addEventListener("click", function () {
    csInterface.evalScript("selectOutputFolder()", function (result) {
        if (result && result !== "" && result !== "null") {
            outputDir = result;
            outputDirInput.value = result;
            updateExportButtons();
        }
    });
});

function updateExportButtons() {
    var ready = analysisData && outputDir;
    var hasRegular = analysisData && analysisData.mapping &&
                     Object.keys(analysisData.mapping).length > 0;
    var hasGolden = analysisData && analysisData.goldenTiles &&
                    analysisData.goldenTiles.length > 0;

    btnExportRegular.disabled = !(ready && hasRegular);
    btnExportGolden.disabled = !(ready && hasGolden);
    btnExportAll.disabled = !(ready && (hasRegular || hasGolden));
}

// ── Export Regular ──
btnExportRegular.addEventListener("click", function () {
    if (!outputDir) return;
    setExporting(true);
    progressText.textContent = "正在导出普通麻将 (01-36)…";
    progressFill.style.width = "30%";

    var dir = outputDir.replace(/\\/g, "/");
    csInterface.evalScript('exportRegularTiles("' + dir + '")', function (raw) {
        handleExportResult(raw, "普通麻将");
        setExporting(false);
    });
});

// ── Export Golden ──
btnExportGolden.addEventListener("click", function () {
    if (!outputDir) return;
    setExporting(true);
    progressText.textContent = "正在导出金麻将 (01-03)…";
    progressFill.style.width = "30%";

    var dir = outputDir.replace(/\\/g, "/");
    csInterface.evalScript('exportGoldenTiles("' + dir + '")', function (raw) {
        handleExportResult(raw, "金麻将");
        setExporting(false);
    });
});

// ── Export All ──
btnExportAll.addEventListener("click", function () {
    if (!outputDir) return;
    setExporting(true);
    progressText.textContent = "正在导出全部麻将…";
    progressFill.style.width = "15%";

    var dir = outputDir.replace(/\\/g, "/");

    csInterface.evalScript('exportRegularTiles("' + dir + '")', function (raw1) {
        handleExportResult(raw1, "普通麻将");
        progressFill.style.width = "60%";
        progressText.textContent = "正在导出金麻将…";

        csInterface.evalScript('exportGoldenTiles("' + dir + '")', function (raw2) {
            handleExportResult(raw2, "金麻将");
            setExporting(false);
        });
    });
});

function handleExportResult(raw, label) {
    try {
        var data = JSON.parse(raw);
        if (data.error) {
            appendLog("error", label + " 导出失败: " + data.error);
        } else {
            appendLog("success",
                label + " 导出完成: " + data.exported + " 张" +
                (data.errors && data.errors.length > 0
                    ? "，" + data.errors.length + " 个错误"
                    : ""));
            if (data.errors) {
                data.errors.forEach(function (e) { appendLog("error", "  " + e); });
            }
        }
    } catch (e) {
        appendLog("error", label + " 返回异常: " + raw);
    }
}

function setExporting(active) {
    progressEl.style.display = active ? "block" : "none";
    if (active) {
        progressFill.style.width = "0%";
        btnExportRegular.disabled = true;
        btnExportGolden.disabled = true;
        btnExportAll.disabled = true;
    } else {
        progressFill.style.width = "100%";
        setTimeout(function () {
            progressEl.style.display = "none";
            updateExportButtons();
        }, 1500);
    }
}

function appendLog(type, text) {
    var line = document.createElement("div");
    line.className = type;
    line.textContent = "[" + new Date().toLocaleTimeString() + "] " + text;
    logEl.appendChild(line);
    logEl.scrollTop = logEl.scrollHeight;
}
