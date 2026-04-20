/* Minimal CSInterface wrapper for Adobe CEP panels */
function CSInterface() {
    this.hostEnvironment = window.__adobe_cep__
        ? JSON.parse(window.__adobe_cep__.getHostEnvironment())
        : {};
}

CSInterface.prototype.evalScript = function (script, callback) {
    if (window.__adobe_cep__) {
        window.__adobe_cep__.evalScript(script, callback || function () {});
    } else if (callback) {
        callback("EvalScript_ErrMessage");
    }
};

CSInterface.prototype.getSystemPath = function (pathType) {
    if (!window.__adobe_cep__) return "";
    var raw = decodeURI(window.__adobe_cep__.getSystemPath(pathType));
    if (navigator.userAgent.indexOf("Windows") >= 0) {
        raw = raw.replace("file:///", "");
    } else {
        raw = raw.replace("file://", "");
    }
    return raw;
};

CSInterface.prototype.addEventListener = function (type, listener) {
    if (window.__adobe_cep__) window.__adobe_cep__.addEventListener(type, listener);
};

CSInterface.prototype.removeEventListener = function (type, listener) {
    if (window.__adobe_cep__) window.__adobe_cep__.removeEventListener(type, listener);
};

CSInterface.prototype.closeExtension = function () {
    if (window.__adobe_cep__) window.__adobe_cep__.closeExtension();
};

var SystemPath = {
    USER_DATA: "userData",
    COMMON_FILES: "commonFiles",
    MY_DOCUMENTS: "myDocuments",
    APPLICATION: "application",
    EXTENSION: "extension",
    HOST_APPLICATION: "hostApplication",
};
