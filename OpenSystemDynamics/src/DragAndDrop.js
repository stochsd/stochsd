class DragAndDrop {
  /** @type {HTMLElement} */
  static #dropArea;
  /** @type {HTMLElement} */
  static #overlay;


  static init() {
    this.#dropArea = document.body;
    this.#overlay = document.getElementById("overlay");

    this.#dropArea.addEventListener("dragenter", (e) => {
      if (!this.#hasFiles(e)) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (this.#hasSingleFile(e)) {
        this.#showOverlay();
      }
    });
    this.#dropArea.addEventListener("dragover", (e) => {
      if (!this.#hasFiles(e)) {
        return;
      }
      // Also needed for files that are not accepted, otherwise the browser opens them instead of the app
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = this.#hasSingleFile(e) ? "copy" : "none";
    });
    this.#overlay.addEventListener("dragleave", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.#hideOverlay();
    });
    this.#overlay.addEventListener("drop", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.#hideOverlay();

      // The browser does not reveal file names until the drop, so the extension can not be checked earlier
      const files = e.dataTransfer.files;
      if (files.length != 1 || !files[0].name.toLowerCase().endsWith(Settings.fileExtension)) {
        return;
      }
      const file = files[0];

      saveChangedAlert(() => {
        fileManager.loadFromFile(file);
      })
    });
  }
  /** False when e.g. selected text is dragged @param {DragEvent} e */
  static #hasFiles(e) {
    return e.dataTransfer.types.includes("Files");
  }
  /** @param {DragEvent} e */
  static #hasSingleFile(e) {
    const items = [...e.dataTransfer.items];
    return items.length == 1 && items[0].kind == "file";
  }
  static #showOverlay() {
    this.#overlay.classList.remove("hidden");
  }
  static #hideOverlay() {
    this.#overlay.classList.add("hidden");
  }
}
