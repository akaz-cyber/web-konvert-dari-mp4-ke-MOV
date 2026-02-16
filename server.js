const express = require("express");
const multer = require("multer");
const cors = require("cors");
const fs = require("fs");
const path = require("path");
const AdmZip = require("adm-zip"); // Untuk baca ZIP
const archiver = require("archiver"); // Untuk bikin ZIP

const ffmpeg = require("fluent-ffmpeg");
const ffmpegPath = require("ffmpeg-static");
ffmpeg.setFfmpegPath(ffmpegPath);

const app = express();
app.use(cors());

const upload = multer({ dest: "uploads/" });
let clients = {};

// Pastikan folder uploads ada
if (!fs.existsSync("uploads")) fs.mkdirSync("uploads");
// Pastikan folder temp ada (untuk ekstrak file sementara)
if (!fs.existsSync("temp")) fs.mkdirSync("temp");

// --- Endpoint SSE (Progress Bar) ---
app.get("/progress/:id", (req, res) => {
  const id = req.params.id;
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  clients[id] = res;
  req.on("close", () => delete clients[id]);
});

// --- Endpoint Convert ZIP ---
app.post("/convert-zip", upload.single("zipFile"), async (req, res) => {
  const processId = req.body.processId;

  if (!req.file) return res.status(400).send("Mana file ZIP-nya?");

  const inputZipPath = req.file.path; // File ZIP mentah
  const extractPath = path.join("temp", `extract-${processId}`); // Folder hasil ekstrak
  const outputPath = path.join("temp", `output-${processId}`); // Folder hasil convert

  // Nama file ZIP final yang akan didownload user
  const finalZipName = `hasil-convert-${Date.now()}.zip`;
  const finalZipPath = path.join("uploads", finalZipName);

  // Buat folder kerja
  if (!fs.existsSync(extractPath)) fs.mkdirSync(extractPath);
  if (!fs.existsSync(outputPath)) fs.mkdirSync(outputPath);

  try {
    console.log(`[${processId}] Membuka ZIP...`);

    // 1. Ekstrak ZIP
    const zip = new AdmZip(inputZipPath);
    zip.extractAllTo(extractPath, true);

    // 2. Cari semua file MP4 di folder ekstrak
    const files = fs.readdirSync(extractPath);
    const mp4Files = files.filter(
      (file) => path.extname(file).toLowerCase() === ".mp4"
    );

    if (mp4Files.length === 0) {
      throw new Error("Tidak ada file MP4 di dalam ZIP ini!");
    }

    console.log(`[${processId}] Ditemukan ${mp4Files.length} file MP4.`);

    // Kirim info total file ke frontend
    if (clients[processId]) {
      clients[processId].write(`data: 0\n\n`); // Mulai 0%
    }

    // 3. Loop Convert Semua File
    let completedCount = 0;

    // Kita pakai Promise.all agar convert berjalan paralel (bersamaan) biar CEPAT
    // Kalau mau satu-satu (antri), ganti jadi loop "for...of" biasa.
    const convertPromises = mp4Files.map((filename) => {
      return new Promise((resolve, reject) => {
        const fileInput = path.join(extractPath, filename);
        const fileOutput = path.join(
          outputPath,
          filename.replace(".mp4", ".mov")
        );

        ffmpeg(fileInput)
          .toFormat("mov")
          .on("end", () => {
            completedCount++;
            // Hitung persentase berdasarkan jumlah file yang selesai
            // Contoh: 2 dari 4 file selesai = 50%
            const percent = (completedCount / mp4Files.length) * 100;

            if (clients[processId]) {
              clients[processId].write(`data: ${percent.toFixed(0)}\n\n`);
            }
            resolve();
          })
          .on("error", (err) => reject(err))
          .save(fileOutput);
      });
    });

    // Tunggu sampai SEMUA video selesai dikonversi
    await Promise.all(convertPromises);

    console.log(`[${processId}] Semua video selesai. Sedang membungkus ZIP...`);

    // 4. Bungkus Hasil MOV ke dalam ZIP baru
    const outputZipStream = fs.createWriteStream(finalZipPath);
    const archive = archiver("zip", { zlib: { level: 9 } });

    outputZipStream.on("close", () => {
      console.log(`[${processId}] ZIP siap dikirim.`);

      // Kirim sinyal 100% selesai
      if (clients[processId]) {
        clients[processId].write(`data: 100\n\n`);
        clients[processId].end();
        delete clients[processId];
      }

      // Download File
      res.download(finalZipPath, finalZipName, (err) => {
        // Hapus SEMUA folder & file sementara setelah 60 detik (Delay IDM)
        setTimeout(() => {
          try {
            if (fs.existsSync(inputZipPath)) fs.unlinkSync(inputZipPath); // Hapus zip upload
            if (fs.existsSync(finalZipPath)) fs.unlinkSync(finalZipPath); // Hapus zip hasil
            fs.rmSync(extractPath, { recursive: true, force: true }); // Hapus folder temp
            fs.rmSync(outputPath, { recursive: true, force: true }); // Hapus folder output
            console.log(`[${processId}] File sampah dibersihkan.`);
          } catch (e) {
            console.error("Gagal bersih-bersih:", e);
          }
        }, 60000);
      });
    });

    archive.on("error", (err) => {
      throw err;
    });
    archive.pipe(outputZipStream);

    // Masukkan semua file dari folder output ke dalam ZIP
    archive.directory(outputPath, false);
    archive.finalize();
  } catch (error) {
    console.error("Error:", error);
    if (clients[processId]) {
      clients[processId].write(`data: error\n\n`);
      clients[processId].end();
    }
    res.status(500).send("Gagal memproses ZIP: " + error.message);

    // Cleanup jika error
    if (fs.existsSync(inputZipPath)) fs.unlinkSync(inputZipPath);
    fs.rmSync(extractPath, { recursive: true, force: true });
    fs.rmSync(outputPath, { recursive: true, force: true });
  }
});

app.listen(3000, () => {
  console.log("Server ZIP Converter SIAP di port 3000");
});
