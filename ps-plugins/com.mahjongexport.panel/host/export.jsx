/* 麻将块导出 — Photoshop ExtendScript
   Auto-analyze PSD structure and batch export tiles as PNG.
   Called from the CEP panel via CSInterface.evalScript(). */

#target photoshop
app.displayDialogs = DialogModes.NO;

var TILE_W = 271;
var TILE_H = 333;

// ==================================================================
//  Analyze
// ==================================================================

function analyzePSD() {
    if (!app.documents.length) return js({ error: "没有打开的文档" });
    var doc = app.activeDocument;

    var result = {
        name: doc.name,
        width: doc.width.as("px"),
        height: doc.height.as("px"),
        tiles: [],
        mapping: {},
        goldenTiles: []
    };

    var bgGroup = findGroup(doc, "BG");
    if (!bgGroup) return js({ error: "找不到 BG 组" });

    var paitiGroup = findGroup(bgGroup, "牌体");
    if (!paitiGroup) return js({ error: "找不到 BG > 牌体 组" });

    // Collect tile-body positions
    for (var g = 0; g < paitiGroup.layers.length; g++) {
        var grp = paitiGroup.layers[g];
        if (grp.typename !== "LayerSet") continue;
        for (var t = 0; t < grp.layers.length; t++) {
            var tl = grp.layers[t];
            var b = tl.bounds;
            var x = b[0].as("px"), y = b[1].as("px");
            var w = b[2].as("px") - x, h = b[3].as("px") - y;
            result.tiles.push({
                name: tl.name,
                x: x, y: y, w: w, h: h,
                cx: x + w / 2, cy: y + h / 2
            });
        }
    }

    // Match top-level icon/stroke layers → nearest tile by center distance
    for (var i = 0; i < doc.layers.length; i++) {
        var l = doc.layers[i];
        if (l.typename === "LayerSet") continue;
        var ln = l.name;
        if (ln.indexOf("选取颜色") >= 0 || ln.indexOf("自然饱和度") >= 0) continue;

        var lb = l.bounds;
        var cx = (lb[0].as("px") + lb[2].as("px")) / 2;
        var cy = (lb[1].as("px") + lb[3].as("px")) / 2;
        var isStroke = ln.indexOf("描边") >= 0;

        var bestTile = null, bestDist = 999999;
        for (var t = 0; t < result.tiles.length; t++) {
            var tile = result.tiles[t];
            var d = Math.abs(cx - tile.cx) + Math.abs(cy - tile.cy);
            if (d < bestDist) { bestDist = d; bestTile = tile; }
        }
        if (!bestTile) continue;

        if (!result.mapping[bestTile.name])
            result.mapping[bestTile.name] = { iconIdx: -1, strokeIdx: -1 };

        if (isStroke) result.mapping[bestTile.name].strokeIdx = i;
        else          result.mapping[bestTile.name].iconIdx = i;
    }

    // Golden tiles
    var goldenGroup = findGroup(doc, "金麻将");
    if (goldenGroup) {
        for (var g = 0; g < goldenGroup.layers.length; g++)
            result.goldenTiles.push({ name: goldenGroup.layers[g].name });
    }

    return js(result);
}

// ==================================================================
//  Export Regular Tiles (01-36)
// ==================================================================

function exportRegularTiles(outputBase) {
    if (!app.documents.length) return js({ error: "没有打开的文档" });
    var doc = app.activeDocument;

    var cutDir  = outputBase + "/节日麻将切图";
    var fullDir = outputBase + "/完整麻将块";
    new Folder(cutDir).create();
    new Folder(fullDir).create();

    var analysis = JSON.parse(analyzePSD());
    if (analysis.error) return js(analysis);

    var tiles   = analysis.tiles;
    var mapping = analysis.mapping;
    var origVis = saveVis(doc);

    var pngOpts = new PNGSaveOptions();
    pngOpts.compression = 6;
    pngOpts.interlaced = false;

    var exported = 0, errors = [];

    for (var t = 0; t < tiles.length; t++) {
        var tile = tiles[t];
        var num  = tile.name;
        var ni   = parseInt(num, 10);
        if (isNaN(ni) || ni > 36) continue;

        var map = mapping[num];
        if (!map || map.iconIdx < 0) { errors.push(num + ": 找不到图标层"); continue; }

        var nn  = pad(ni);
        var sel = rect(tile.x, tile.y, TILE_W, TILE_H);

        try {
            // ─ Cutout (icon + stroke, trimmed) ─
            hideAll(doc);
            if (map.strokeIdx >= 0) doc.layers[map.strokeIdx].visible = true;
            doc.layers[map.iconIdx].visible = true;

            doc.selection.select(sel);
            doc.selection.copy(true);

            var cd = app.documents.add(TILE_W, TILE_H, doc.resolution,
                        "c" + nn, NewDocumentMode.RGB, DocumentFill.TRANSPARENT);
            cd.paste();
            try { cd.trim(TrimType.TRANSPARENT, true, true, true, true); } catch (e) {}
            cd.saveAs(new File(cutDir + "/" + nn + ".png"), pngOpts, true, Extension.LOWERCASE);
            cd.close(SaveOptions.DONOTSAVECHANGES);

            // ─ Full tile (icon + stroke + tile body, 271×333) ─
            app.activeDocument = doc;
            hideAll(doc);
            showTileBody(doc, num);
            if (map.strokeIdx >= 0) doc.layers[map.strokeIdx].visible = true;
            doc.layers[map.iconIdx].visible = true;

            doc.selection.select(sel);
            doc.selection.copy(true);

            var fd = app.documents.add(TILE_W, TILE_H, doc.resolution,
                        "f" + nn, NewDocumentMode.RGB, DocumentFill.TRANSPARENT);
            fd.paste();
            fd.saveAs(new File(fullDir + "/" + nn + ".png"), pngOpts, true, Extension.LOWERCASE);
            fd.close(SaveOptions.DONOTSAVECHANGES);

            app.activeDocument = doc;
            exported++;
        } catch (e) {
            errors.push(nn + ": " + e.message);
            try { app.activeDocument = doc; } catch (x) {}
        }
    }

    restoreVis(doc, origVis);
    return js({ success: true, exported: exported, errors: errors, outputDir: outputBase });
}

// ==================================================================
//  Export Golden Tiles
// ==================================================================

function exportGoldenTiles(outputBase) {
    if (!app.documents.length) return js({ error: "没有打开的文档" });
    var doc = app.activeDocument;

    var cutDir  = outputBase + "/节日麻将切图";
    var fullDir = outputBase + "/完整麻将块";
    new Folder(cutDir).create();
    new Folder(fullDir).create();

    var goldenGroup = findGroup(doc, "金麻将");
    if (!goldenGroup) return js({ error: "找不到 金麻将 组" });

    // Golden → tile body 37/38/39
    var goldenCfg = [
        { name: "金麻将01", tileNum: "37" },
        { name: "金麻将02", tileNum: "38" },
        { name: "金麻将03", tileNum: "39" }
    ];

    var tilePos = collectTilePositions(doc);
    var origVis = saveVis(doc);

    var pngOpts = new PNGSaveOptions();
    pngOpts.compression = 6;
    pngOpts.interlaced = false;

    var CUTOUT_W = 246, CUTOUT_H = 303;
    var exported = 0, errors = [];

    for (var i = 0; i < goldenCfg.length; i++) {
        var gc  = goldenCfg[i];
        var pos = tilePos[gc.tileNum];
        if (!pos) { errors.push(gc.name + ": 找不到牌体 " + gc.tileNum); continue; }

        var sel = rect(pos.x, pos.y, TILE_W, TILE_H);
        try {
            // ─ Cutout (golden group only, scaled to 246×303) ─
            hideAll(doc);
            goldenGroup.visible = true;
            showAllChildren(goldenGroup);

            doc.selection.select(sel);
            doc.selection.copy(true);

            var cd = app.documents.add(TILE_W, TILE_H, doc.resolution,
                        gc.name + "_c", NewDocumentMode.RGB, DocumentFill.TRANSPARENT);
            cd.paste();
            cd.resizeImage(UnitValue(CUTOUT_W, "px"), UnitValue(CUTOUT_H, "px"),
                           undefined, ResampleMethod.BICUBICSHARPER);
            cd.saveAs(new File(cutDir + "/" + gc.name + ".png"), pngOpts, true, Extension.LOWERCASE);
            cd.close(SaveOptions.DONOTSAVECHANGES);

            // ─ Full tile (golden + tile body) ─
            app.activeDocument = doc;
            hideAll(doc);
            goldenGroup.visible = true;
            showAllChildren(goldenGroup);
            showTileBody(doc, gc.tileNum);

            doc.selection.select(sel);
            doc.selection.copy(true);

            var fd = app.documents.add(TILE_W, TILE_H, doc.resolution,
                        gc.name + "_f", NewDocumentMode.RGB, DocumentFill.TRANSPARENT);
            fd.paste();
            fd.saveAs(new File(fullDir + "/" + gc.name + ".png"), pngOpts, true, Extension.LOWERCASE);
            fd.close(SaveOptions.DONOTSAVECHANGES);

            app.activeDocument = doc;
            exported++;
        } catch (e) {
            errors.push(gc.name + ": " + e.message);
            try { app.activeDocument = doc; } catch (x) {}
        }
    }

    restoreVis(doc, origVis);
    return js({ success: true, exported: exported, errors: errors });
}

// ==================================================================
//  Folder picker
// ==================================================================

function selectOutputFolder() {
    var f = Folder.selectDialog("选择导出目录");
    return f ? f.fsName : "";
}

// ==================================================================
//  Helpers
// ==================================================================

function findGroup(parent, name) {
    for (var i = 0; i < parent.layers.length; i++) {
        if (parent.layers[i].name === name && parent.layers[i].typename === "LayerSet")
            return parent.layers[i];
    }
    return null;
}

function hideAll(doc) {
    for (var i = 0; i < doc.layers.length; i++) doc.layers[i].visible = false;
}

function saveVis(doc) {
    var v = [];
    for (var i = 0; i < doc.layers.length; i++) v.push(doc.layers[i].visible);
    return v;
}

function restoreVis(doc, v) {
    for (var i = 0; i < doc.layers.length; i++)
        if (i < v.length) doc.layers[i].visible = v[i];
}

function showTileBody(doc, tileNum) {
    var bg = findGroup(doc, "BG");
    if (!bg) return;
    bg.visible = true;
    for (var i = 0; i < bg.layers.length; i++) {
        var sub = bg.layers[i];
        if (sub.name === "牌体" && sub.typename === "LayerSet") {
            sub.visible = true;
            for (var j = 0; j < sub.layers.length; j++) {
                var mg = sub.layers[j];
                if (mg.typename === "LayerSet") {
                    mg.visible = true;
                    for (var k = 0; k < mg.layers.length; k++)
                        mg.layers[k].visible = (mg.layers[k].name === tileNum);
                }
            }
        } else {
            sub.visible = false;
        }
    }
}

function showAllChildren(layerSet) {
    for (var i = 0; i < layerSet.layers.length; i++) {
        layerSet.layers[i].visible = true;
        if (layerSet.layers[i].typename === "LayerSet")
            showAllChildren(layerSet.layers[i]);
    }
}

function collectTilePositions(doc) {
    var pos = {};
    var bg = findGroup(doc, "BG");
    if (!bg) return pos;
    var pt = findGroup(bg, "牌体");
    if (!pt) return pos;
    for (var g = 0; g < pt.layers.length; g++) {
        var grp = pt.layers[g];
        if (grp.typename !== "LayerSet") continue;
        for (var t = 0; t < grp.layers.length; t++) {
            var tl = grp.layers[t];
            pos[tl.name] = {
                x: tl.bounds[0].as("px"),
                y: tl.bounds[1].as("px")
            };
        }
    }
    return pos;
}

function rect(x, y, w, h) {
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
}

function pad(n) { return (n < 10 ? "0" : "") + String(n); }

// Simple JSON serializer (ExtendScript has no native JSON in older PS)
function js(obj) { return _js(obj); }
function _js(v) {
    if (v === null || v === undefined) return "null";
    var t = typeof v;
    if (t === "number" || t === "boolean") return String(v);
    if (t === "string")
        return '"' + v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
                       .replace(/\n/g, "\\n").replace(/\r/g, "\\r") + '"';
    if (v instanceof Array) {
        var a = [];
        for (var i = 0; i < v.length; i++) a.push(_js(v[i]));
        return "[" + a.join(",") + "]";
    }
    if (t === "object") {
        var p = [];
        for (var k in v) {
            if (v.hasOwnProperty(k)) p.push('"' + k + '":' + _js(v[k]));
        }
        return "{" + p.join(",") + "}";
    }
    return String(v);
}
