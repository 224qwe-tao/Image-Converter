window.addEventListener("DOMContentLoaded", () => {
  const fileInput = document.getElementById("fileInput");
  const dropZone = document.getElementById("dropZone");
  const fileListEl = document.getElementById("fileList");
  const thumbListEl = document.getElementById("thumbList");
  const statusEl = document.getElementById("status");

  const convertBtn = document.getElementById("convertBtn");
  const clearBtn = document.getElementById("clearBtn");

  const pageSizeSelect = document.getElementById("pageSize");
  const orientationSelect = document.getElementById("orientation");
  const marginInput = document.getElementById("marginInput");
  const fitModeSelect = document.getElementById("fitMode");
  const fileNameInput = document.getElementById("fileNameInput");
  const autoRotateCheckbox = document.getElementById("autoRotate");

  const convertFormatSelect = document.getElementById("convertFormat");
  const convertImagesBtn = document.getElementById("convertImagesBtn");
  const convertedListEl = document.getElementById("convertedList");

  let imageEntries = []; // { name, blob, previewUrl? }

  // --- Helpers ---

  function setStatus(msg) {
    statusEl.textContent = msg;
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

  function updateButtons() {
    const has = imageEntries.length > 0;
    convertBtn.disabled = !has;
    clearBtn.disabled = !has;
    convertImagesBtn.disabled = !has;
  }

  function updateFileList() {
    fileListEl.innerHTML = "";

    if (!imageEntries.length) {
      const li = document.createElement("li");
      li.textContent = "No images selected.";
      fileListEl.appendChild(li);
      updateButtons();
      return;
    }

    imageEntries.forEach((entry) => {
      const li = document.createElement("li");
      const sizeKB =
        entry.blob && typeof entry.blob.size === "number"
          ? Math.round(entry.blob.size / 1024)
          : null;
      li.textContent = sizeKB
        ? `${entry.name} (${sizeKB} KB)`
        : entry.name;
      fileListEl.appendChild(li);
    });

    updateButtons();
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

  // Add new image files to existing list (append, not replace)
  function handleFiles(files) {
    const arr = Array.from(files);
    let added = 0;

    arr.forEach((file) => {
      if (!isImageFile(file.name, file.type || "")) {
        return;
      }
      imageEntries.push({ name: file.name, blob: file });
      added++;
    });

    if (!added) {
      if (!imageEntries.length) {
        setStatus("No supported images found.");
      } else {
        setStatus("No new supported images found.");
      }
    } else {
      setStatus(`Added ${added} image(s). You can reorder or remove them.`);
      // Clear converted results when image set changes
      convertedListEl.innerHTML = "";
    }

    renderThumbnails();
    updateFileList();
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
      updateButtons();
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

    updateButtons();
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

  // --- Image format converter ---

  // Convert a blob image to PNG/JPEG/WEBP
  async function convertImage(entry, format) {
    return new Promise(async (resolve, reject) => {
      try {
        const img = await loadImageFromBlob(entry.blob);

        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");

        canvas.width = img.width;
        canvas.height = img.height;
        ctx.drawImage(img, 0, 0);

        const quality = 0.92; // for JPEG/WEBP
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error("Failed to create blob"));
              return;
            }
            const newName =
              entry.name.replace(/\.[^.]+$/, "") + "." + (format === "jpeg" ? "jpg" : format);
            resolve({ name: newName, blob });
          },
          "image/" + format,
          quality
        );
      } catch (err) {
        reject(err);
      }
    });
  }

  async function convertAllImages() {
    if (!imageEntries.length) {
      alert("No images to convert.");
      return;
    }

    const format = convertFormatSelect.value;
    convertedListEl.innerHTML = "Converting...";

    const results = [];

    for (const entry of imageEntries) {
      try {
        const c = await convertImage(entry, format);
        results.push(c);
      } catch (err) {
        console.error("Error converting", entry.name, err);
      }
    }

    convertedListEl.innerHTML = "";

    if (!results.length) {
      convertedListEl.textContent = "No images were converted.";
      return;
    }

    results.forEach((result) => {
      const url = URL.createObjectURL(result.blob);

      const div = document.createElement("div");
      div.className = "converted-item";

      const nameSpan = document.createElement("span");
      nameSpan.textContent = result.name;

      const link = document.createElement("a");
      link.className = "download-link";
      link.href = url;
      link.download = result.name;
      link.textContent = "Download";

      div.appendChild(nameSpan);
      div.appendChild(link);
      convertedListEl.appendChild(div);
    });
  }

  // --- Clear all images ---

  function clearAllImages() {
    // Revoke existing preview URLs
    imageEntries.forEach((entry) => {
      if (entry.previewUrl) {
        URL.revokeObjectURL(entry.previewUrl);
      }
    });
    imageEntries = [];
    thumbListEl.innerHTML = "";
    fileListEl.innerHTML = "";
    convertedListEl.innerHTML = "";
    setStatus("Cleared all images.");
    renderThumbnails();
    updateFileList();
  }

  // --- Event listeners ---

  fileInput.addEventListener("change", (e) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFiles(e.target.files);  // append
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
      handleFiles(e.dataTransfer.files); // append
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
      updateFileList();
    } else if (
      btn.classList.contains("move-down") &&
      index < imageEntries.length - 1
    ) {
      const tmp = imageEntries[index + 1];
      imageEntries[index + 1] = imageEntries[index];
      imageEntries[index] = tmp;
      renderThumbnails();
      updateFileList();
    } else if (btn.classList.contains("remove-image")) {
      const removed = imageEntries.splice(index, 1)[0];
      if (removed && removed.previewUrl) {
        URL.revokeObjectURL(removed.previewUrl);
      }
      renderThumbnails();
      updateFileList();
    }
  });

  // Convert to PDF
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

  // Convert images format
  convertImagesBtn.addEventListener("click", () => {
    convertAllImages();
  });

  // Clear all images
  clearBtn.addEventListener("click", () => {
    clearAllImages();
  });

  // Initial state
  renderThumbnails();
  updateFileList();
  setStatus("");
});
