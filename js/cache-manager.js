"use strict";

/* ==========================================
   COMPENDIO DI PREGHIERE
   CACHE MANAGER
========================================== */

(() => {

    /* ======================================
       ELEMENTS
    ====================================== */

    const elements = {
        totalFiles: document.getElementById("totalFiles"),
        cachedFiles: document.getElementById("cachedFiles"),
        missingFiles: document.getElementById("missingFiles"),
        cacheVersion: document.getElementById("cacheVersion"),

        verifyButton: document.getElementById("verifyButton"),
        missingButton: document.getElementById("missingButton"),
        rebuildButton: document.getElementById("rebuildButton"),
        filesButton: document.getElementById("filesButton"),

        progressSection: document.getElementById("progressSection"),
        progressTitle: document.getElementById("progressTitle"),
        progressPercent: document.getElementById("progressPercent"),
        progressBar: document.getElementById("progressBar"),
        progressFill: document.getElementById("progressFill"),
        progressDetails: document.getElementById("progressDetails"),
        currentFile: document.getElementById("currentFile"),

        resultSection: document.getElementById("resultSection"),
        resultTitle: document.getElementById("resultTitle"),
        resultMessage: document.getElementById("resultMessage"),

        fileSection: document.getElementById("fileSection"),
        fileCount: document.getElementById("fileCount"),
        fileList: document.getElementById("fileList")
    };

    /* ======================================
       STATE
    ====================================== */

    let operationRunning = false;

    let currentFiles = {
        cached: [],
        missing: [],
        failed: []
    };

    let currentFilter = "all";

    /* ======================================
       SERVICE WORKER
    ====================================== */

    async function getActiveWorker() {

        if (!("serviceWorker" in navigator)) {
            throw new Error(
                "Il browser non supporta Service Worker."
            );
        }

        const registration =
            await navigator.serviceWorker.getRegistration();

        if (!registration) {
            throw new Error(
                "Service Worker non registrato. Apri prima la pagina principale dell'app."
            );
        }

        if (!registration.active) {
            throw new Error(
                "Il Service Worker non è ancora attivo. Ricarica la pagina e riprova."
            );
        }

        return registration.active;
    }

    /* ======================================
       SEND COMMAND TO SERVICE WORKER
    ====================================== */

    async function sendCommand(type, onProgress) {

        const worker = await getActiveWorker();

        return new Promise((resolve, reject) => {

            const channel = new MessageChannel();

            let finished = false;

            const timeout = setTimeout(() => {

                if (finished) return;

                finished = true;
                channel.port1.close();

                reject(
                    new Error(
                        "Tempo di attesa superato. Controlla la connessione e riprova."
                    )
                );

            }, 10 * 60 * 1000);

            channel.port1.onmessage = event => {

                const data = event.data || {};

                if (data.type === "CACHE_PROGRESS") {

                    if (typeof onProgress === "function") {
                        onProgress(data);
                    }

                }

                if (data.final === true) {

                    if (finished) return;

                    finished = true;

                    clearTimeout(timeout);
                    channel.port1.close();

                    if (data.error) {
                        reject(new Error(data.error));
                    } else {
                        resolve(data);
                    }

                }

            };

            channel.port1.onmessageerror = () => {

                if (finished) return;

                finished = true;

                clearTimeout(timeout);
                channel.port1.close();

                reject(
                    new Error(
                        "Errore durante la comunicazione con il Service Worker."
                    )
                );

            };

            try {

                worker.postMessage(
                    { type },
                    [channel.port2]
                );

            } catch (error) {

                finished = true;

                clearTimeout(timeout);
                channel.port1.close();

                reject(error);

            }

        });
    }

    /* ======================================
       BUTTON CONTROL
    ====================================== */

    function setButtonsDisabled(disabled) {

        elements.verifyButton.disabled = disabled;
        elements.missingButton.disabled = disabled;
        elements.rebuildButton.disabled = disabled;
        elements.filesButton.disabled = disabled;

    }

    /* ======================================
       PROGRESS DISPLAY
    ====================================== */

    function showProgress(title) {

        elements.progressSection.hidden = false;

        elements.progressTitle.textContent = title;

        elements.progressPercent.textContent = "0%";

        elements.progressFill.style.width = "0%";

        elements.progressBar.setAttribute(
            "aria-valuenow",
            "0"
        );

        elements.progressDetails.textContent =
            "Preparazione dell'operazione...";

        elements.currentFile.textContent = "";

    }

    function updateProgress(data) {

        const total = Number(data.total) || 0;
        const completed = Number(data.completed) || 0;

        const percent = total > 0
            ? Math.round((completed / total) * 100)
            : 100;

        elements.progressPercent.textContent =
            percent + "%";

        elements.progressFill.style.width =
            percent + "%";

        elements.progressBar.setAttribute(
            "aria-valuenow",
            String(percent)
        );

        const downloaded = Number(data.downloaded) || 0;
        const failed = Number(data.failed) || 0;

        elements.progressDetails.textContent =
            completed + " / " + total +
            " completati · " +
            downloaded + " scaricati · " +
            failed + " errori";

        elements.currentFile.textContent =
            data.currentFile
                ? "File: " + data.currentFile
                : "";

        if (data.phase === "installing") {
            elements.progressTitle.textContent =
                "Installazione dei file nella cache...";
        } else {
            elements.progressTitle.textContent =
                "Download dei file...";
        }

    }

    function hideProgress() {
        elements.progressSection.hidden = true;
    }

    /* ======================================
       RESULT DISPLAY
    ====================================== */

    function showResult(type, title, message) {

        elements.resultSection.hidden = false;

        elements.resultSection.className =
            "result-section " + type;

        elements.resultTitle.textContent = title;

        elements.resultMessage.textContent = message;

    }

    function hideResult() {

        elements.resultSection.hidden = true;

        elements.resultSection.className =
            "result-section";

    }

    /* ======================================
       CACHE SUMMARY
    ====================================== */

    function updateSummary(status) {

        if (!status) return;

        elements.totalFiles.textContent =
            status.total ?? "—";

        elements.cachedFiles.textContent =
            status.cachedCount ?? "—";

        elements.missingFiles.textContent =
            status.missingCount ?? "—";

        elements.cacheVersion.textContent =
            status.cacheName || "Non disponibile";

        currentFiles.cached = status.cached || [];
        currentFiles.missing = status.missing || [];

        renderFiles();

    }

    /* ======================================
       FILE LIST
    ====================================== */

    function renderFiles() {

        const cachedSet = new Set(currentFiles.cached);
        const missingSet = new Set(currentFiles.missing);
        const failedSet = new Set(currentFiles.failed);

        const allFiles = [
            ...currentFiles.cached,
            ...currentFiles.missing
        ];

        const uniqueFiles = [...new Set(allFiles)];

        let filteredFiles = uniqueFiles;

        if (currentFilter === "cached") {

            filteredFiles = uniqueFiles.filter(
                file => cachedSet.has(file)
            );

        } else if (currentFilter === "missing") {

            filteredFiles = uniqueFiles.filter(
                file => missingSet.has(file)
            );

        } else if (currentFilter === "failed") {

            filteredFiles = uniqueFiles.filter(
                file => failedSet.has(file)
            );

        }

        elements.fileList.replaceChildren();

        elements.fileCount.textContent =
            filteredFiles.length + " file";

        if (filteredFiles.length === 0) {

            const empty = document.createElement("p");

            empty.className = "empty-message";

            empty.textContent =
                "Nessun file da visualizzare.";

            elements.fileList.appendChild(empty);

            return;

        }

        for (const file of filteredFiles) {

            const item = document.createElement("div");
            item.className = "file-item";

            const name = document.createElement("span");
            name.className = "file-name";
            name.textContent = file;

            const status = document.createElement("span");
            status.className = "file-status";

            if (failedSet.has(file)) {

                status.classList.add("failed");
                status.textContent = "ERRORE";

            } else if (cachedSet.has(file)) {

                status.classList.add("cached");
                status.textContent = "SALVATO";

            } else {

                status.classList.add("missing");
                status.textContent = "MANCANTE";

            }

            item.appendChild(name);
            item.appendChild(status);

            elements.fileList.appendChild(item);

        }

    }

    /* ======================================
       FAILED FILES
    ====================================== */

    function extractFailedFiles(result) {

        if (!Array.isArray(result.failedFiles)) {
            return [];
        }

        return result.failedFiles.map(item => {

            if (typeof item === "string") {
                return item;
            }

            return item.file || "File non identificato";

        });

    }

    /* ======================================
       VERIFY CACHE
    ====================================== */

    async function verifyCache() {

        const result = await sendCommand(
            "GET_CACHE_STATUS"
        );

        if (!result.success) {
            throw new Error(
                result.error || "Impossibile verificare la cache."
            );
        }

        currentFiles.failed = [];

        updateSummary(result);

        elements.fileSection.hidden = false;

        if (result.missingCount === 0) {

            showResult(
                "success",
                "Cache completa",
                "Tutti i file previsti sono presenti nella cache."
            );

        } else {

            showResult(
                "warning",
                "Cache incompleta",
                result.missingCount +
                " file non sono ancora presenti nella cache."
            );

        }

        return result;

    }

    /* ======================================
       RUN OPERATION
    ====================================== */

    async function runOperation(
        command,
        progressTitle,
        successTitle,
        successMessage
    ) {

        if (operationRunning) return;

        operationRunning = true;

        setButtonsDisabled(true);

        hideResult();

        showProgress(progressTitle);

        try {

            const result = await sendCommand(
                command,
                updateProgress
            );

            hideProgress();

            currentFiles.failed =
                extractFailedFiles(result);

            if (command === "FETCH_MISSING") {

                if (result.status) {
                    updateSummary(result.status);
                } else {
                    await verifyCache();
                }

                if (result.success) {

                    showResult(
                        "success",
                        successTitle,
                        successMessage
                    );

                } else {

                    showResult(
                        "warning",
                        "Download incompleto",
                        result.failed +
                        " file non sono stati scaricati. " +
                        "Controlla la lista dei file mancanti."
                    );

                }

            } else if (
                command === "CLEAR_CACHE_AND_FETCH_ALL" ||
                command === "UPDATE_APP"
            ) {

                if (result.success && result.status) {

                    updateSummary(result.status);

                    showResult(
                        "success",
                        successTitle,
                        successMessage
                    );

                } else {

                    showResult(
                        "error",
                        "Aggiornamento non completato",
                        result.message ||
                        "La cache non è stata aggiornata completamente. " +
                        "La cache precedente è stata conservata, " +
                        "salvo eventuali file già copiati prima di un errore."
                    );

                    try {
                        const status = await sendCommand(
                            "GET_CACHE_STATUS"
                        );

                        updateSummary(status);

                    } catch (statusError) {
                        console.error(statusError);
                    }

                }

            }

            elements.fileSection.hidden = false;

            renderFiles();

        } catch (error) {

            hideProgress();

            showResult(
                "error",
                "Errore",
                error.message || String(error)
            );

            console.error(
                "Cache Manager:",
                error
            );

        } finally {

            operationRunning = false;

            setButtonsDisabled(false);

        }

    }

    /* ======================================
       EVENT LISTENERS
    ====================================== */

    elements.verifyButton.addEventListener(
        "click",
        async () => {

            if (operationRunning) return;

            operationRunning = true;

            setButtonsDisabled(true);

            hideResult();

            showProgress("Verifica della cache...");

            try {

                const result = await verifyCache();

                hideProgress();

                if (result.missingCount === 0) {

                    showResult(
                        "success",
                        "Verifica completata",
                        "Tutti i file sono presenti."
                    );

                } else {

                    showResult(
                        "warning",
                        "Verifica completata",
                        result.missingCount +
                        " file mancanti."
                    );

                }

            } catch (error) {

                hideProgress();

                showResult(
                    "error",
                    "Verifica non riuscita",
                    error.message || String(error)
                );

            } finally {

                operationRunning = false;

                setButtonsDisabled(false);

            }

        }
    );

    elements.missingButton.addEventListener(
        "click",
        () => {

            runOperation(
                "FETCH_MISSING",
                "Download dei file mancanti...",
                "Download completato",
                "I file mancanti sono stati scaricati correttamente."
            );

        }
    );

    elements.rebuildButton.addEventListener(
        "click",
        () => {

            const confirmed = window.confirm(
                "Vuoi scaricare nuovamente tutti i file e ricreare la cache?\n\n" +
                "La cache esistente sarà conservata se il download dei file non sarà completo."
            );

            if (!confirmed) return;

            runOperation(
                "CLEAR_CACHE_AND_FETCH_ALL",
                "Ricreazione completa della cache...",
                "Cache aggiornata",
                "Tutti i file sono stati scaricati e inseriti nella cache."
            );

        }
    );

    elements.filesButton.addEventListener(
        "click",
        async () => {

            if (operationRunning) return;

            operationRunning = true;

            setButtonsDisabled(true);

            try {

                await verifyCache();

                elements.fileSection.hidden = false;

                elements.fileSection.scrollIntoView({
                    behavior: "smooth",
                    block: "start"
                });

            } catch (error) {

                showResult(
                    "error",
                    "Impossibile visualizzare i file",
                    error.message || String(error)
                );

            } finally {

                operationRunning = false;

                setButtonsDisabled(false);

            }

        }
    );

    /* ======================================
       FILE FILTERS
    ====================================== */

    document
        .querySelectorAll(".filter-button")
        .forEach(button => {

            button.addEventListener("click", () => {

                document
                    .querySelectorAll(".filter-button")
                    .forEach(item => {
                        item.classList.remove("active");
                    });

                button.classList.add("active");

                currentFilter = button.dataset.filter;

                renderFiles();

            });

        });

    /* ======================================
       INITIALIZATION
    ====================================== */

    async function initialize() {

        try {

            await verifyCache();

        } catch (error) {

            showResult(
                "warning",
                "In attesa del Service Worker",
                error.message ||
                "Apri prima la pagina principale dell'app e riprova."
            );

        }

    }

    initialize();

})();