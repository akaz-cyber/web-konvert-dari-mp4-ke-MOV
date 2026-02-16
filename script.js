async function convertVideo() {
  const input = document.getElementById("fileInput");
  const btn = document.getElementById("btnConvert");
  const status = document.getElementById("status");
  const progressContainer = document.getElementById("progressContainer");
  const progressBar = document.getElementById("progressBar");

  if (!input.files[0]) {
    alert("Pilih file ZIP dulu!");
    return;
  }

  const processId = Date.now().toString();

  // UI Reset
  btn.disabled = true;
  btn.innerText = "Memproses...";
  status.innerText = "Mengupload ZIP...";
  progressContainer.style.display = "block";
  progressBar.style.width = "0%";
  progressBar.innerText = "0%";
  progressBar.style.backgroundColor = "#28a745";

  // Listen Progress
  const eventSource = new EventSource(
    `http://localhost:3000/progress/${processId}`
  );

  eventSource.onmessage = function (event) {
    const data = event.data;
    if (data === "error") {
      eventSource.close();
      progressBar.style.backgroundColor = "red";
      status.innerText = "Gagal memproses ZIP.";
      btn.disabled = false;
      btn.innerText = "Coba Lagi";
    } else {
      const percent = parseFloat(data);
      progressBar.style.width = percent + "%";
      progressBar.innerText = Math.round(percent) + "%";

      if (percent < 100) {
        status.innerText = `Mengkonversi video... (${Math.round(percent)}%)`;
      } else {
        status.innerText = "Membungkus ZIP hasil...";
        eventSource.close();
      }
    }
  };

  // Upload File
  const formData = new FormData();
  formData.append("processId", processId); // ID duluan
  formData.append("zipFile", input.files[0]); //zip file

  try {
    const response = await fetch("http://localhost:3000/convert-zip", {
      method: "POST",
      body: formData,
    });

    if (!response.ok) throw new Error("Gagal di server");

    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    // hasil download
    a.download = `hasil_convert_${processId}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();

    status.innerText = "Selesai! ZIP terdownload.";
  } catch (err) {
    console.error(err);
    status.innerText = "Error: " + err.message;
    eventSource.close();
  } finally {
    btn.disabled = false;
    btn.innerText = "Convert ZIP Lagi";
  }
}
