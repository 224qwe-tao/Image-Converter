window.addEventListener("DOMContentLoaded", () => {
  const fileInput = document.getElementById("fileInput");
  const dropZone = document.getElementById("dropZone");
  const fileListEl = document.getElementById("fileList");
  const thumbListEl = document.getElementById("thumbList");
  const statusEl = document.getElementById("status");
  const convertBtn = document.getElementById("convertBtn");
  const pageSizeSelect = document.getElementById("pageSize");
  const orientationSelect = document.getElementById("orientation");
  const marginInput = document.getElementById("marginInput");
  const fitModeSelect = document.getElementById("fitMode");
  const fileNameInput = document.getElementById("fileNameInput");
  const autoRotateCheckbox = document.getElementById("autoRotate");

  let selectedFiles = [];
  let imageEntries = []; // { name, blob, previewUrl? }

  // --- Helpers ---

  function setStatus(msg) {
    statusEl.textContent = msg;
  }

  function updateFileList() {
    fileListEl.innerHTML = "";

    if (!selectedFiles.length) {
      const li = document.createElement("li");
      li.textContent = "No files selected.";
      fileListEl.appendChild(li);
      convertBtn.disabled = true;
      return;
    }

    selectedFiles.forEach((file) => {
      const li = document.createElement("li");
      li.textContent = `${file.name} (${Math.round(file.size / 1024)} KB)`;
      fileListEl.appendChild(li);
    });

    // Enabled only when images are prepared
    convertBtn.disabled = !imageEntries.length;
  }

  function isImageFile(name, type) {
    const lower = name.toLowerCase();
    return (
      (type && type.startsWith("image/")) ||
      lower.endsWith(".jpg") ||
      lower.endsWith(".jpeg") ||
      lower.endsWith(".png") ||
      lower.endsWith(".webp")
    );
  }

  // Load a Blob as HTMLImageElement
  function loadImageFromBlob(blob) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(img.src);
        resolve(img);
      };
      img.onerror = (err) => {
        reject(err);
      };
      img.src = URL.createObjectURL(blob);
    });
  }

  // Extract image blobs from images and zip files
  async function extractImagesFromFiles(files) {
    const images = [];

    for (const file of files) {
      const lowerName = file.name.toLowerCase();

      if (isImageFile(file.name, file.type || "")) {
        images.push({ name: file.name, blob: file });
      } else if (lowerName.endsWith(".zip") || file.type === "application/zip") {
        setStatus(`Reading ZIP: ${file.name} ...`);
        try {
          if (!window.JSZip) {
            throw new Error("JSZip library is not loaded.");
          }
          const zip = await window.JSZip.loadAsync(file);
          const zipFiles = zip.files;

          for (const entryName in zipFiles) {
            const entry = zipFiles[entryName];
            if (entry.dir) continue;
            if (!/\.(jpe?g|png|webp)$/i.test(entry.name)) continue;

            const blob = await entry.async("blob");
            images.push({ name: entry.name, blob });
          }
        } catch (err) {
          console.error("Error reading ZIP:", file.name, err);

          let msg =
            "This ZIP file cannot be read in the browser.\n\n" +
            "It may use a compression method or format that JSZip does not support, " +
            "or it may not be a standard ZIP archive.\n\n" +
            "Please unzip it on your computer and upload the image files directly.";

          // Only mention encryption if the library explicitly says so
          if (
            err &&
            typeof err.message === "string" &&
            err.message.toLowerCase().includes("encrypted")
          ) {
            msg =
              "This ZIP file appears to be encrypted / password-protected, " +
              "and the browser cannot open encrypted ZIP files.\n\n" +
              "Please remove the password or unzip it on your computer and upload the images directly.";
          }

          alert(msg + "\n\nFile: " + file.name);

          // Skip this ZIP and continue with other files
          continue;
        }
      } else {
        // non-image, non-zip: ignore
      }
    }

    // Sort by file name (natural order)
    images.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, {
        numeric: true,
        sensitivity: "base",
      })
    );

    return images;
  }

  // Render thumbnail list for current imageEntries (with reorder & remove buttons)
  function renderThumbnails() {
    thumbListEl.innerHTML = "";

    if (!imageEntries.length) {
      const emptyMsg = document.createElement("p");
      emptyMsg.textContent = "No images loaded yet. Add some files above.";
      emptyMsg.style.fontSize = "0.8rem";
      emptyMsg.style.color = "#6b7280";
      thumbListEl.appendChild(emptyMsg);
      convertBtn.disabled = true;
      return;
    }

    imageEntries.forEach((entry, index) => {
      if (!entry.previewUrl) {
        entry.previewUrl = URL.createObjectURL(entry.blob);
      }

      const item = document.createElement("div");
      item.className = "thumb-item";

      const img = document.createElement("img");
      img.className = "thumb-img";
      img.src = entry.previewUrl;
      img.alt = entry.name;

      const nameEl = document.createElement("div");
      nameEl.className = "thumb-name";
      nameEl.textContent = entry.name;

      const controls = document.createElement("div");
      controls.className = "thumb-controls";

      const upBtn = document.createElement("button");
      upBtn.className = "thumb-btn move-up";
      upBtn.textContent = "▲";
      upBtn.dataset.index = index;

      const downBtn = document.createElement("button");
      downBtn.className = "thumb-btn move-down";
      downBtn.textContent = "▼";
      downBtn.dataset.index = index;

      const removeBtn = document.createElement("button");
      removeBtn.className = "thumb-btn remove-image";
      removeBtn.textContent = "✖";
      removeBtn.dataset.index = index;

      controls.appendChild(upBtn);
      controls.appendChild(downBtn);
      controls.appendChild(removeBtn);

      item.appendChild(img);
      item.appendChild(nameEl);
      item.appendChild(controls);

      thumbListEl.appendChild(item);
    });

    convertBtn.disabled = !imageEntries.length;
  }

  // mm -> pt (jsPDF uses points)
  function mmToPt(mm) {
    return (mm * 72) / 25.4;
  }

  // Create PDF from current imageEntries in their order
  async function createPdfFromImages(entries) {
    if (!entries.length) {
      alert("No images found. Please add some images first.");
      return;
    }

    if (!window.jspdf || !window.jspdf.jsPDF) {
      alert("jsPDF library is not loaded. Please check your script tags.");
      return;
    }
    const { jsPDF } = window.jspdf;

    const format = pageSizeSelect.value === "letter" ? "letter" : "a4";
    const orientation =
      orientationSelect.value === "landscape" ? "landscape" : "portrait";

    let marginMm = parseFloat(marginInput.value);
    if (Number.isNaN(marginMm) || marginMm < 0) marginMm = 0;
    const marginPt = mmToPt(marginMm);

    const fitMode = fitModeSelect.value; // "fitPage" | "fitWidth" | "fitHeight"
    const autoRotate = autoRotateCheckbox.checked;

    setStatus("Creating PDF, please wait...");
    convertBtn.disabled = true;

    const pdf = new jsPDF({
      orientation,
      unit: "pt",
      format,
    });

    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();

    const availableWidth = Math.max(pageWidth - 2 * marginPt, 1);
    const availableHeight = Math.max(pageHeight - 2 * marginPt, 1);

    const pageIsPortrait = pageHeight >= pageWidth;

    let isFirstPage = true;
    let index = 0;

    for (const entry of entries) {
      index++;
      setStatus(`Processing image ${index} of ${entries.length} ...`);

      try {
        const img = await loadImageFromBlob(entry.blob);

        // Draw to canvas (also converts webp → jpeg)
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");

        canvas.width = img.width;
        canvas.height = img.height;
        ctx.drawImage(img, 0, 0);

        const imgData = canvas.toDataURL("image/jpeg", 0.9);

        const imgWidth = img.width;
        const imgHeight = img.height;
        const imgIsPortrait = imgHeight >= imgWidth;

        // Decide if we should rotate this image 90°
        const shouldRotate =
          autoRotate && pageIsPortrait !== imgIsPortrait; // portrait vs landscape mismatch

        // baseW/H: dimensions *after* rotation
        const baseW = shouldRotate ? imgHeight : imgWidth;
        const baseH = shouldRotate ? imgWidth : imgHeight;

        // Scaling to fit
        let scale;
        if (fitMode === "fitWidth") {
          scale = availableWidth / baseW;
          if (baseH * scale > availableHeight) {
            scale = availableHeight / baseH;
          }
        } else if (fitMode === "fitHeight") {
          scale = availableHeight / baseH;
          if (baseW * scale > availableWidth) {
            scale = availableWidth / baseW;
          }
        } else {
          // fitPage
          scale = Math.min(
            availableWidth / baseW,
            availableHeight / baseH
          );
        }

        const pdfBaseW = baseW * scale; // bounding box width
        const pdfBaseH = baseH * scale; // bounding box height

        // Actual width/height passed to addImage (before rotation)
        const pdfImgW = imgWidth * scale;
        const pdfImgH = imgHeight * scale;

        // Centered bounding box
        const boxX = marginPt + (availableWidth - pdfBaseW) / 2;
        const boxY = marginPt + (availableHeight - pdfBaseH) / 2;

        let x = boxX;
        let y = boxY;
        let rotation = 0;

        if (shouldRotate) {
          const boundingW = pdfImgH;
          const boundingH = pdfImgW;
          x = marginPt + (availableWidth - boundingW) / 2;
          y = marginPt + (availableHeight - boundingH) / 2;
          rotation = 90;
        }

        if (!isFirstPage) {
          pdf.addPage();
        } else {
          isFirstPage = false;
        }

        pdf.addImage(
          imgData,
          "JPEG",
          x,
          y,
          pdfImgW,
          pdfImgH,
          undefined,
          "FAST",
          rotation
        );
      } catch (err) {
        console.error("Error processing image", entry.name, err);
        alert("Failed to process image: " + entry.name);
      }
    }

    setStatus("Saving PDF...");

    let baseName = (fileNameInput.value || "").trim();
    if (!baseName) baseName = "images_to_pdf";
    if (!baseName.toLowerCase().endsWith(".pdf")) {
      baseName += ".pdf";
    }

    pdf.save(baseName);
    setStatus("Done! PDF downloaded.");
    convertBtn.disabled = false;
  }

  // --- Event handlers ---

  function clearImageEntries() {
    imageEntries.forEach((entry) => {
      if (entry.previewUrl) {
        URL.revokeObjectURL(entry.previewUrl);
      }
    });
    imageEntries = [];
  }

  async function handleFiles(files) {
    selectedFiles = Array.from(files);
    clearImageEntries();
    renderThumbnails();
    updateFileList();

    if (!selectedFiles.length) {
      setStatus("");
      return;
    }

    try {
      setStatus("Extracting images...");
      const extracted = await extractImagesFromFiles(selectedFiles);

      if (!extracted.length) {
        setStatus("No images found in selected files or ZIPs.");
        clearImageEntries();
        renderThumbnails();
        updateFileList();
        return;
      }

      imageEntries = extracted;
      setStatus("Images loaded. You can reorder or remove them, then click 'Convert to PDF'.");
      renderThumbnails();
      updateFileList();
    } catch (err) {
      console.error(err);
      alert("An error occurred while loading images.");
      setStatus("Error while loading images.");
    }
  }

  fileInput.addEventListener("change", (e) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFiles(e.target.files);
    }
  });

  dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropZone.classList.add("drag-over");
  });

  dropZone.addEventListener("dragleave", (e) => {
    e.preventDefault();
    dropZone.classList.remove("drag-over");
  });

  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("drag-over");
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFiles(e.dataTransfer.files);
    }
  });

  // Reorder / remove by clicking buttons on thumbnails
  thumbListEl.addEventListener("click", (e) => {
    const btn = e.target;
    if (!btn.classList.contains("thumb-btn")) return;

    const index = parseInt(btn.dataset.index, 10);
    if (Number.isNaN(index)) return;

    if (btn.classList.contains("move-up") && index > 0) {
      const tmp = imageEntries[index - 1];
      imageEntries[index - 1] = imageEntries[index];
      imageEntries[index] = tmp;
      renderThumbnails();
    } else if (
      btn.classList.contains("move-down") &&
      index < imageEntries.length - 1
    ) {
      const tmp = imageEntries[index + 1];
      imageEntries[index + 1] = imageEntries[index];
      imageEntries[index] = tmp;
      renderThumbnails();
    } else if (btn.classList.contains("remove-image")) {
      const removed = imageEntries.splice(index, 1)[0];
      if (removed && removed.previewUrl) {
        URL.revokeObjectURL(removed.previewUrl);
      }
      renderThumbnails();
      updateFileList();
    }
  });

  // Convert button: directly create PDF with current order
  convertBtn.addEventListener("click", async () => {
    if (!imageEntries.length) {
      alert("No images to convert. Please add some files first.");
      return;
    }

    try {
      await createPdfFromImages(imageEntries);
    } catch (err) {
      console.error(err);
      alert("An error occurred while creating the PDF.");
      convertBtn.disabled = false;
    }
  });

  // Initial state
  renderThumbnails();
  updateFileList();
  setStatus("");
});
