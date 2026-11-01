"use strict";

/* ==========================================
   COMPENDIO DI PREGHIERE
   CACHE MANAGER
========================================== */

(() => {

    /* ======================================
       ELEMENTS
    ====================================== */

    const installButton =
        document.getElementById("installButton");

    const verifyButton =
        document.getElementById("verifyButton");

    const fetchMissingButton =
        document.getElementById("fetchMissingButton");

    const clearFetchButton =
        document.getElementById("clearFetchButton");

    const viewFilesButton =
        document.getElementById("viewFilesButton");

    const progressBar =
        document.getElementById("progressBar");

    const progressText =
        document.getElementById("progressText");

    const currentFile =
        document.getElementById("currentFile");

    const statusMessage =
        document.getElementById("statusMessage");

    const fileList =
        document.getElementById("fileList");


    /* ======================================
       STATE
    ====================================== */

    let registration = null;
    let deferredInstallPrompt = null;
    let operationRunning = false;


    /* ======================================
       UI HELPERS
    ====================================== */

    function setStatus(message, type = "info") {
        if (!statusMessage) return;

        statusMessage.textContent = message;
        statusMessage.dataset.status = type;
    }


    function setProgress(current, total) {
        if (!progressBar) return;

        const percentage = total > 0
            ? Math.round((current / total) * 100)
            : 0;

        progressBar.max = 100;
        progressBar.value = percentage;

        if (progressText) {
            progressText.textContent =
                percentage + "% (" +
                current + " / " + total + ")";
        }
    }


    function setCurrentFile(file) {
        if (!currentFile) return;

        currentFile.textContent = file || "";
    }


    function resetProgress() {
        setProgress(0, 100);
        setCurrentFile("");
    }


    function setButtonsDisabled(disabled) {
        [
            installButton,
            verifyButton,
            fetchMissingButton,
            clearFetchButton,
            viewFilesButton
        ].forEach(button => {
            if (button) {
                button.disabled = disabled;
            }
        });

        if (installButton && deferredInstallPrompt) {
            installButton.disabled = disabled;
        }
    }


    function startOperation() {
        if (operationRunning) return false;

        operationRunning = true;
        setButtonsDisabled(true);
        resetProgress();

        return true;
    }


    function finishOperation() {
        operationRunning = false;
        setButtonsDisabled(false);
    }


    /* ======================================
       FILE LIST
    ====================================== */

    function renderFiles(files) {
        if (!fileList) return;

        fileList.replaceChildren();

        if (!Array.isArray(files) || files.length === 0) {
            const empty = document.createElement("p");

            empty.textContent = "No files to display.";

            fileList.appendChild(empty);
            return;
        }

        const fragment = document.createDocumentFragment();

        files.forEach(item => {
            const row = document.createElement("div");

            row.className = "cache-file-row";

            const name = document.createElement("span");

            name.className = "cache-file-name";
            name.textContent = item.file;

            const status = document.createElement("span");

            status.className = item.cached
                ? "cache-file-status cached"
                : "cache-file-status missing";

            status.textContent = item.cached
                ? "Cached"
                : "Missing";

            row.appendChild(name);
            row.appendChild(status);

            fragment.appendChild(row);
        });

        fileList.appendChild(fragment);
    }


    /* ======================================
       SERVICE WORKER REGISTRATION

       Registration happens only on this page.
    ====================================== */

    async function registerServiceWorker() {
        if (!("serviceWorker" in navigator)) {
            throw new Error(
                "This browser does not support Service Workers."
            );
        }

        if (!window.isSecureContext) {
            throw new Error(
                "Service Workers require HTTPS or localhost."
            );
        }

        setStatus("Registering Service Worker...", "info");

        registration = await navigator.serviceWorker.register(
            "./service-worker.js",
            {
                scope: "./"
            }
        );

        await navigator.serviceWorker.ready;

        registration = await navigator.serviceWorker.getRegistration("./");

        if (!registration || !registration.active) {
            throw new Error(
                "Service Worker is not active yet. Please reload this page."
            );
        }

        setStatus(
            "Service Worker is ready. You can manage the cache.",
            "success"
        );

        return registration;
    }


    /* ======================================
       SEND COMMAND TO SERVICE WORKER

       Progress messages are received through
       MessageChannel. The final response is
       resolved even when success is false,
       so the interface can display details.
    ====================================== */

    function sendCommand(type, onProgress) {
        return new Promise((resolve, reject) => {

            if (!registration || !registration.active) {
                reject(
                    new Error("Service Worker is not active.")
                );
                return;
            }

            const worker = registration.active;

            const channel = new MessageChannel();

            let completed = false;

            function finish(result) {
                if (completed) return;

                completed = true;

                channel.port1.close();

                resolve(result);
            }

            channel.port1.onmessage = event => {
                const data = event.data || {};

                if (data.type === "PROGRESS") {
                    if (typeof onProgress === "function") {
                        onProgress(data);
                    }

                    return;
                }

                if (data.final === true) {
                    finish(data);
                }
            };

            channel.port1.onmessageerror = () => {
                if (completed) return;

                completed = true;
                channel.port1.close();

                reject(
                    new Error(
                        "Could not read the Service Worker response."
                    )
                );
            };

            try {
                worker.postMessage(
                    { type },
                    [channel.port2]
                );
            } catch (error) {
                channel.port1.close();

                reject(error);
            }
        });
    }


    /* ======================================
       VERIFY CACHE
    ====================================== */

    async function verifyCache() {
        if (!startOperation()) return;

        try {
            setStatus("Checking cached files...", "info");

            const result = await sendCommand(
                "GET_CACHE_STATUS"
            );

            if (!result.success) {
                throw new Error(
                    result.error || "Could not verify cache."
                );
            }

            renderFiles(result.files);

            setProgress(result.cached, result.total);

            setStatus(
                "Verification complete: " +
                result.cached + " cached, " +
                result.missing + " missing, " +
                result.total + " total files.",
                result.missing === 0 ? "success" : "warning"
            );

        } catch (error) {
            console.error(error);

            setStatus(
                "Verification failed: " + error.message,
                "error"
            );

        } finally {
            finishOperation();
        }
    }


    /* ======================================
       FETCH MISSING FILES
    ====================================== */

    async function fetchMissingFiles() {
        if (!startOperation()) return;

        try {
            setStatus(
                "Downloading missing files...",
                "info"
            );

            const result = await sendCommand(
                "FETCH_MISSING",
                data => {
                    if (data.total) {
                        setProgress(
                            data.current || 0,
                            data.total
                        );
                    }

                    if (data.file) {
                        setCurrentFile(data.file);
                    }
                }
            );

            if (result.success) {
                setStatus(
                    "Download complete. " +
                    result.downloaded +
                    " new files downloaded. " +
                    result.alreadyCached +
                    " files were already cached.",
                    "success"
                );
            } else {
                const failedFiles = (result.errors || [])
                    .map(item => item.file)
                    .join(", ");

                setStatus(
                    "Download completed with errors. " +
                    result.downloaded +
                    " downloaded, " +
                    result.failed +
                    " failed. " +
                    failedFiles,
                    "error"
                );
            }

            await refreshFileStatus();

        } catch (error) {
            console.error(error);

            setStatus(
                "Download failed: " + error.message,
                "error"
            );

        } finally {
            finishOperation();
        }
    }


    /* ======================================
       CLEAR CACHE & FETCH ALL
    ====================================== */

    async function clearCacheAndFetchAll() {
        if (!startOperation()) return;

        const confirmed = window.confirm(
            "This will download all application files again. " +
            "The existing cache will be backed up before replacement. " +
            "Continue?"
        );

        if (!confirmed) {
            finishOperation();
            return;
        }

        try {
            setStatus(
                "Preparing full cache replacement...",
                "info"
            );

            const result = await sendCommand(
                "CLEAR_CACHE_AND_FETCH_ALL",
                data => {
                    if (data.phase === "downloading") {
                        setStatus(
                            "Downloading files...",
                            "info"
                        );

                        if (data.total) {
                            setProgress(
                                data.current || 0,
                                data.total
                            );
                        }

                        if (data.file) {
                            setCurrentFile(data.file);
                        }
                    }

                    if (data.phase === "backup") {
                        setStatus(
                            "Backing up existing cache...",
                            "info"
                        );
                    }

                    if (data.phase === "replacing") {
                        setStatus(
                            "Replacing existing cache...",
                            "info"
                        );

                        if (data.total) {
                            setProgress(
                                data.current || 0,
                                data.total
                            );
                        }
                    }

                    if (data.phase === "rollback") {
                        setStatus(
                            "Replacement failed. Restoring previous cache...",
                            "warning"
                        );
                    }
                }
            );

            if (result.success) {
                setProgress(
                    result.cached || result.total,
                    result.total
                );

                setStatus(
                    "Success! All " +
                    result.total +
                    " application files have been downloaded and cached.",
                    "success"
                );

            } else {
                let message = result.message ||
                    "Cache replacement failed.";

                if (result.error) {
                    message += " " + result.error;
                }

                if (result.restored === true) {
                    message += " Your previous cache was restored.";
                }

                if (result.restored === false) {
                    message +=
                        " The backup cache was retained because restoration failed.";
                }

                setStatus(message, "error");
            }

            await refreshFileStatus();

        } catch (error) {
            console.error(error);

            setStatus(
                "Cache operation failed: " + error.message,
                "error"
            );

        } finally {
            finishOperation();
        }
    }


    /* ======================================
       VIEW / REFRESH FILE STATUS
    ====================================== */

    async function refreshFileStatus() {
        const result = await sendCommand(
            "GET_CACHE_STATUS"
        );

        if (result.success) {
            renderFiles(result.files);

            setProgress(
                result.cached,
                result.total
            );
        }

        return result;
    }


    async function viewFiles() {
        if (!startOperation()) return;

        try {
            setStatus(
                "Loading file list...",
                "info"
            );

            const result = await refreshFileStatus();

            setStatus(
                "Showing " +
                result.total +
                " expected files. " +
                result.cached +
                " cached and " +
                result.missing +
                " missing.",
                "success"
            );

        } catch (error) {
            console.error(error);

            setStatus(
                "Could not load file list: " + error.message,
                "error"
            );

        } finally {
            finishOperation();
        }
    }


    /* ======================================
       PWA INSTALLATION
    ====================================== */

    window.addEventListener(
        "beforeinstallprompt",
        event => {
            event.preventDefault();

            deferredInstallPrompt = event;

            if (installButton) {
                installButton.hidden = false;
                installButton.disabled = false;
            }

            setStatus(
                "The application can be installed.",
                "success"
            );
        }
    );


    window.addEventListener(
        "appinstalled",
        () => {
            deferredInstallPrompt = null;

            if (installButton) {
                installButton.hidden = true;
            }

            setStatus(
                "Compendio has been installed.",
                "success"
            );
        }
    );


    async function installApp() {
        if (!deferredInstallPrompt) {
            setStatus(
                "The installation prompt is not available in this browser. " +
                "Use the browser menu and choose Install App or Add to Home Screen.",
                "warning"
            );

            return;
        }

        try {
            deferredInstallPrompt.prompt();

            const choice =
                await deferredInstallPrompt.userChoice;

            if (choice.outcome === "accepted") {
                setStatus(
                    "Installation accepted.",
                    "success"
                );
            } else {
                setStatus(
                    "Installation was cancelled.",
                    "warning"
                );
            }

        } catch (error) {
            console.error(error);

            setStatus(
                "Installation failed: " + error.message,
                "error"
            );

        } finally {
            deferredInstallPrompt = null;

            if (installButton) {
                installButton.disabled = true;
            }
        }
    }


    /* ======================================
       BUTTON EVENTS
    ====================================== */

    if (verifyButton) {
        verifyButton.addEventListener(
            "click",
            verifyCache
        );
    }

    if (fetchMissingButton) {
        fetchMissingButton.addEventListener(
            "click",
            fetchMissingFiles
        );
    }

    if (clearFetchButton) {
        clearFetchButton.addEventListener(
            "click",
            clearCacheAndFetchAll
        );
    }

    if (viewFilesButton) {
        viewFilesButton.addEventListener(
            "click",
            viewFiles
        );
    }

    if (installButton) {
        installButton.addEventListener(
            "click",
            installApp
        );
    }


    /* ======================================
       INITIALIZATION
    ====================================== */

    async function initialize() {
        if (installButton) {
            installButton.hidden = true;
        }

        resetProgress();

        try {
            await registerServiceWorker();

            await refreshFileStatus();

        } catch (error) {
            console.error(
                "Cache Manager initialization failed:",
                error
            );

            setStatus(
                "Cache Manager could not initialize: " +
                error.message,
                "error"
            );
        }
    }


    initialize();

})();