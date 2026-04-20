/* Vita Mahjong — Photoshop ExtendScript (host-side)
   Functions called from the CEP panel via CSInterface.evalScript() */

#target photoshop
app.displayDialogs = DialogModes.NO;

// ── Place a PNG file as a Smart Object in the active document ──
function placeFileAsSmartObject(filePath) {
    if (!app.documents.length) return "ERROR:没有打开的文档";
    var f = new File(filePath);
    if (!f.exists) return "ERROR:文件不存在 " + filePath;

    var doc = app.activeDocument;

    // "Place" command creates a Smart Object
    var desc = new ActionDescriptor();
    desc.putPath(charIDToTypeID("null"), f);
    desc.putEnumerated(
        charIDToTypeID("FTcs"),
        charIDToTypeID("QCSt"),
        charIDToTypeID("Qcsa") // Actual Size — keeps original resolution
    );
    executeAction(charIDToTypeID("Plc "), desc, DialogModes.NO);

    // The placed layer name defaults to the filename
    var layerName = doc.activeLayer.name;
    return "OK:" + layerName;
}

// ── Export the currently selected layer as a trimmed PNG ──
function exportActiveLayerAsPNG(outputPath) {
    if (!app.documents.length) return "ERROR:没有打开的文档";
    var doc = app.activeDocument;
    var layer = doc.activeLayer;

    var dupDoc = app.documents.add(
        doc.width, doc.height, doc.resolution,
        "export_temp", NewDocumentMode.RGB, DocumentFill.TRANSPARENT
    );
    app.activeDocument = doc;
    layer.duplicate(dupDoc, ElementPlacement.INSIDE);

    app.activeDocument = dupDoc;
    try {
        dupDoc.trim(TrimType.TRANSPARENT, true, true, true, true);
    } catch (e) {
        // trim fails on fully-transparent docs; ignore
    }

    var pngOpts = new PNGSaveOptions();
    pngOpts.compression = 6;
    pngOpts.interlaced = false;
    dupDoc.saveAs(new File(outputPath), pngOpts, true, Extension.LOWERCASE);
    dupDoc.close(SaveOptions.DONOTSAVECHANGES);

    app.activeDocument = doc;
    return "OK:" + outputPath;
}

// ── Get basic info about the active document ──
function getDocInfo() {
    if (!app.documents.length) return '{"error":"没有打开的文档"}';
    var doc = app.activeDocument;
    var info = '{"name":"' + esc(doc.name) + '",'
             + '"width":' + doc.width.as("px") + ','
             + '"height":' + doc.height.as("px") + ','
             + '"layers":' + doc.layers.length + '}';
    return info;
}

function esc(s) {
    return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}
