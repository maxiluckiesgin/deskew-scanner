/* Worker deteksi sudut dokumen.
   Semua pekerjaan berat (detektor lokal + OpenCV.js) berjalan di sini,
   bukan di main thread halaman. Memuat dan menjalankan OpenCV di main
   thread membekukan UI ponsel selama beberapa detik sampai puluhan
   detik ("hang" saat memilih Deteksi ulang); di worker halaman tetap
   responsif, titik sudut tetap bisa digeser untuk membatalkan, dan
   halaman bisa menghentikan worker ini bila melewati batas waktu.
   OpenCV tidak lagi dibundel di paket halaman: ia dimuat lazy dari CDN
   (versi terpin + verifikasi SRI) hanya saat pengguna menekan Deteksi
   ulang, lalu disimpan di Cache Storage perangkat. */
"use strict";

importScripts("detect-local.d4f3ea16f5.js");

var latestId = 0;

/* ---------- cache persisten mesin (Cache Storage) ----------
   OpenCV 4.10.0 (~10 MB) diunduh dari CDN jsDelivr (paket npm
   @techstark/opencv-js@4.10.0-release.1, build OpenCV.js 4.10.0 dari
   pihak ketiga; distribusi resmi docs.opencv.org tidak mengirim
   header CORS sehingga tidak bisa di-fetch, dicache, atau
   diverifikasi SRI dari browser — karena itu byte paket ini
   diverifikasi terhadap hash SRI terpin di bawah sebelum dijalankan)
   pada pemakaian pertama,
   lalu disimpan di Cache Storage perangkat; pembukaan berikutnya
   dilayani dari cache itu, bukan unduh ulang. Invalidasi ketat: URL
   CDN terpin versi persis dan nama cache berversi; cache versi lama
   dihapus. Bila versi mesin berubah, URL, hash SRI, DAN versi cache
   wajib diganti bersama. Nama cache ini harus sama dengan di
   index.html. Hanya berkas mesin yang dicache — foto tidak pernah
   dicache. Berkas mesin yang belum terverifikasi SRI tidak pernah
   dijalankan: tidak ada jalur importScripts langsung tanpa
   verifikasi. Bila CDN tidak terjangkau atau hash tidak cocok,
   deteksi lokal tetap jalan dan halaman menampilkan pesan jujur. */
var ENGINE_CACHE_NAME = "scan-engines-v2";
var OPENCV_URL =
  "https://cdn.jsdelivr.net/npm/@techstark/opencv-js@4.10.0-release.1/dist/opencv.js";
var OPENCV_SRI =
  "sha384-XsTfGA62I8LzqS3D7IcgiSOCrJuECWLcg4s1M0AnrkDCcJ8lXX+j+qdg+o6t7KZa";
var openCvSource = null; /* cache | network-cached | network */

function cleanupOldEngineCaches() {
  if (!self.caches || !self.caches.keys) return Promise.resolve();
  return self.caches.keys().then(function (names) {
    return Promise.all(names.filter(function (n) {
      return n.indexOf("scan-engines-") === 0 && n !== ENGINE_CACHE_NAME;
    }).map(function (n) { return self.caches.delete(n); }));
  }).catch(function () {});
}

/* Verifikasi SRI (SHA-384) atas byte berkas mesin sebelum dijalankan
   atau disimpan ke cache. Fail-closed: bila crypto.subtle tidak
   tersedia (konteks tidak aman), berkas dianggap tidak terverifikasi
   dan tidak dijalankan. */
function verifyIntegrity(blob, integrity) {
  if (!integrity) return Promise.resolve(true);
  if (!self.crypto || !self.crypto.subtle || !blob.arrayBuffer)
    return Promise.resolve(false);
  return blob.arrayBuffer().then(function (buf) {
    return self.crypto.subtle.digest("SHA-384", buf);
  }).then(function (digest) {
    var bytes = new Uint8Array(digest), bin = "";
    for (var i = 0; i < bytes.length; i++)
      bin += String.fromCharCode(bytes[i]);
    return "sha384-" + self.btoa(bin) === integrity;
  }).catch(function () { return false; });
}
function integrityError() {
  var err = new Error("Verifikasi SRI berkas mesin gagal");
  err.integrity = true;
  return err;
}

/* Ambil berkas mesin cache-first dari CDN, terverifikasi SRI.
   Mengembalikan {blob, source}; source "cache" hanya bila benar-benar
   dari Cache Storage. Entri cache yang hash-nya tidak cocok dibuang
   dan diunduh ulang sekali; unduhan yang tidak cocok tidak disimpan
   dan tidak dijalankan (error berflag integrity). */
function fetchEngineAsset(url, integrity) {
  function fromNetwork(cache) {
    return fetch(url, { mode: "cors", credentials: "omit" })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        var copy = cache ? res.clone() : null;
        return res.blob().then(function (blob) {
          return verifyIntegrity(blob, integrity).then(function (ok) {
            if (!ok) throw integrityError();
            if (!cache) return { blob: blob, source: "network" };
            return cache.put(url, copy).then(function () {
              return { blob: blob, source: "network-cached" };
            }).catch(function () {
              return { blob: blob, source: "network" };
            });
          });
        });
      });
  }
  if (!self.caches || !self.caches.open)
    return fromNetwork(null);
  return cleanupOldEngineCaches()
    .then(function () { return self.caches.open(ENGINE_CACHE_NAME); })
    .then(function (cache) {
      return cache.match(url).then(function (hit) {
        if (!hit) return fromNetwork(cache);
        return hit.blob().then(function (blob) {
          return verifyIntegrity(blob, integrity).then(function (ok) {
            if (ok) return { blob: blob, source: "cache" };
            return cache.delete(url).then(function () {
              return fromNetwork(cache);
            });
          });
        });
      });
    })
    .catch(function (err) {
      if (err && err.integrity) throw err;
      return fromNetwork(null);
    });
}

/* ---------- OpenCV.js (dimuat sekali, lazy, di worker) ---------- */
var openCvState = "idle"; /* idle | loading | ready | failed */
var openCvWaiters = [];

function flushOpenCvWaiters(err) {
  var waiters = openCvWaiters;
  openCvWaiters = [];
  waiters.forEach(function (cb) { cb(err); });
}

function ensureOpenCV(cb) {
  if (self.cv && self.cv.Mat) { cb(null); return; }
  if (openCvState === "failed") { cb(new Error("OpenCV gagal dimuat")); return; }
  openCvWaiters.push(cb);
  if (openCvState === "loading") return;
  openCvState = "loading";
  fetchEngineAsset(OPENCV_URL, OPENCV_SRI).then(function (asset) {
    var blobUrl = URL.createObjectURL(asset.blob);
    try {
      importScripts(blobUrl);
      openCvSource = asset.source;
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  }).catch(function (err) {
    /* Tidak ada jalur tanpa verifikasi: CDN gagal/hash tidak cocok
       berarti OpenCV tidak dimuat, deteksi lokal tetap dipakai. */
    throw err;
  }).then(function () {
    waitForOpenCvRuntime();
  }).catch(function (e) {
    openCvState = "failed";
    flushOpenCvWaiters(e);
  });
}

function waitForOpenCvRuntime() {
  /* Runtime WebAssembly siap secara async setelah skrip dievaluasi;
     tunggu cv.Mat muncul dengan batas waktu. Polling ini hanya
     memblokir worker, bukan halaman. */
  var deadline = Date.now() + 25000;
  (function poll() {
    if (self.cv && self.cv.Mat) {
      openCvState = "ready";
      flushOpenCvWaiters(null);
    } else if (Date.now() > deadline) {
      openCvState = "failed";
      flushOpenCvWaiters(new Error("OpenCV melewati batas waktu muat"));
    } else {
      setTimeout(poll, 120);
    }
  })();
}

/* Deteksi quad kertas dengan OpenCV, banyak dokumen sekaligus:
   grayscale -> blur -> Canny dan adaptive threshold, plus tiga cabang
   lawan warna (kanal dominan R/G/B) yang memisahkan strip berwarna
   tipis dari latar yang kecerahannya mirip. Semua kontur besar
   (RETR_LIST, bukan hanya terluar) jadi kandidat quad; himpunan
   dokumen dipilih selectQuadSet dari detect-local (non-tumpang-tindih,
   urutan baca), sama seperti detektor lokal.
   Input RGBA mentah (sudah di-downscale halaman, maks. 720 px).
   Mengembalikan {docs, candidates, corners, confidence, level,
   engine} atau null; halaman memutuskan berapa dokumen dipakai. */
function detectWithOpenCV(cv, rgba, W, H) {
  var diag = Math.hypot(W, H);
  var mats = [];
  function track(m) { mats.push(m); return m; }
  try {
    var src = track(new cv.Mat(H, W, cv.CV_8UC4));
    src.data.set(rgba);
    var gray = track(new cv.Mat());
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    var blur = track(new cv.Mat());
    cv.GaussianBlur(gray, blur, new cv.Size(5, 5), 0);

    var branches = [];
    var edges = track(new cv.Mat());
    cv.Canny(blur, edges, 50, 150);
    var kernel3 = track(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3)));
    var edgesDil = track(new cv.Mat());
    cv.dilate(edges, edgesDil, kernel3);
    branches.push(edgesDil);

    var adapt = track(new cv.Mat());
    cv.adaptiveThreshold(blur, adapt, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C,
      cv.THRESH_BINARY_INV, 51, 12);
    var kernel9 = track(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(9, 9)));
    var adaptClosed = track(new cv.Mat());
    cv.morphologyEx(adapt, adaptClosed, cv.MORPH_CLOSE, kernel9);
    branches.push(adaptClosed);

    /* cabang lawan warna: opp = kanal - rata-rata dua kanal lain,
       di-threshold > 4. Strip kemerahan muncul di cabang R, meja
       kebiruan di cabang B; keduanya komponen terpisah. */
    var channels = new cv.MatVector();
    cv.split(src, channels);
    var chanMats = [channels.get(0), channels.get(1), channels.get(2)];
    chanMats.forEach(function (m) { track(m); });
    var kernel7 = track(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(7, 7)));
    for (var c = 0; c < 3; c++) {
      var tmp = track(new cv.Mat());
      cv.addWeighted(chanMats[c], 1, chanMats[(c + 1) % 3], -0.5, 0, tmp);
      var opp = track(new cv.Mat());
      cv.addWeighted(tmp, 1, chanMats[(c + 2) % 3], -0.5, 0, opp);
      var oppBlur = track(new cv.Mat());
      cv.GaussianBlur(opp, oppBlur, new cv.Size(5, 5), 0);
      var oppBin = track(new cv.Mat());
      cv.threshold(oppBlur, oppBin, 4, 255, cv.THRESH_BINARY);
      var oppClosed = track(new cv.Mat());
      cv.morphologyEx(oppBin, oppClosed, cv.MORPH_CLOSE, kernel7);
      branches.push(oppClosed);
    }
    channels.delete();

    var pool = [];
    branches.forEach(function (binary) {
      var contours = new cv.MatVector();
      var hierarchy = new cv.Mat();
      mats.push(hierarchy);
      try {
        cv.findContours(binary, contours, hierarchy,
          cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
        var idx = [];
        for (var i = 0; i < contours.size(); i++) idx.push(i);
        idx.sort(function (a, b) {
          return cv.contourArea(contours.get(b)) - cv.contourArea(contours.get(a));
        });
        idx.slice(0, 28).forEach(function (ci) {
          var contour = contours.get(ci);
          var area = cv.contourArea(contour);
          var frac = area / (W * H);
          if (frac < 0.025 || frac > 0.97) return;
          var peri = cv.arcLength(contour, true);
          [0.02, 0.015, 0.03].forEach(function (eps) {
            var approx = new cv.Mat();
            try {
              cv.approxPolyDP(contour, approx, eps * peri, true);
              if (approx.rows !== 4 || !cv.isContourConvex(approx)) return;
              var pts = [];
              for (var k = 0; k < 4; k++)
                pts.push({ x: approx.data32S[k * 2], y: approx.data32S[k * 2 + 1] });
              var quad = orderCorners(pts);
              var qa = quadArea(quad), qFrac = qa / (W * H);
              if (qFrac < 0.025 || qFrac > 0.97) return;
              var angles = [], edgeLens = [];
              for (var j = 0; j < 4; j++) {
                var prev = quad[(j + 3) % 4], cur = quad[j], next = quad[(j + 1) % 4];
                var v1 = { x: prev.x - cur.x, y: prev.y - cur.y },
                    v2 = { x: next.x - cur.x, y: next.y - cur.y };
                var cosA = (v1.x * v2.x + v1.y * v2.y) /
                  ((Math.hypot(v1.x, v1.y) || 1) * (Math.hypot(v2.x, v2.y) || 1));
                angles.push(Math.acos(Math.max(-1, Math.min(1, cosA))) * 180 / Math.PI);
                edgeLens.push(Math.hypot(next.x - cur.x, next.y - cur.y));
              }
              if (Math.min.apply(null, edgeLens) < diag * 0.045) return;
              if (angles.some(function (a) { return a < 30 || a > 150; })) return;
              var angleScore = angles.reduce(function (acc, a) {
                return acc + Math.max(0, 1 - Math.abs(a - 90) / 60);
              }, 0) / 4;
              var areaScore = qFrac < 0.12 ? qFrac / 0.12
                : (qFrac > 0.88 ? Math.max(0.2, 1 - (qFrac - 0.88) * 6) : 1);
              var fillRatio = Math.min(area, qa) / Math.max(area, qa);
              var conf = Math.max(0, Math.min(1,
                0.22 + 0.26 * angleScore + 0.22 * areaScore + 0.18 * fillRatio));
              pool.push({
                corners: quad.map(function (pt) {
                  return { x: pt.x / W, y: pt.y / H };
                }),
                confidence: conf,
                areaFrac: qFrac,
                debug: { fill: fillRatio, angle: angleScore } /* kontras tidak diukur di jalur OpenCV */
              });
            } finally { approx.delete(); }
          });
        });
      } finally { contours.delete(); }
    });
    if (!pool.length) return null;
    pool.sort(function (a, b) { return b.confidence - a.confidence; });
    var kept = [];
    pool.forEach(function (cand) {
      for (var i = 0; i < kept.length; i++)
        if (quadIoU(kept[i].corners, cand.corners) > 0.72) return;
      kept.push(cand);
    });
    var docs = selectQuadSet(kept).map(function (cand) {
      return { corners: cand.corners, confidence: cand.confidence,
        level: levelOf(cand.confidence) };
    });
    if (!docs.length) return null;
    /* pool kandidat untuk pencarian dokumen berikutnya oleh halaman */
    var candidates = kept.slice(0, 24).map(function (cand) {
      return { corners: cand.corners, confidence: cand.confidence,
        level: levelOf(cand.confidence), areaFrac: cand.areaFrac,
        debug: cand.debug };
    });
    var avg = docs.reduce(function (a, d) { return a + d.confidence; }, 0) / docs.length;
    return {
      docs: docs,
      candidates: candidates,
      corners: docs[0].corners,
      confidence: avg,
      level: levelOf(avg),
      engine: "opencv"
    };
  } finally {
    mats.forEach(function (m) { try { m.delete(); } catch (e) {} });
  }
}

self.onmessage = function (ev) {
  var msg = ev.data || {};
  var id = msg.id;
  latestId = id;

  /* 1) detektor lokal dulu, hasilnya langsung dikirim supaya sudut
        bisa diperbarui tanpa menunggu OpenCV */
  var local = null;
  try {
    local = detectPaperQuads(
      new Uint8ClampedArray(msg.local.buffer), msg.local.w, msg.local.h);
    if (local) local.engine = "lokal";
  } catch (e) { local = null; }
  self.postMessage({ id: id, type: "local", result: local });

  if (!msg.cv) return;

  /* 2) OpenCV di latar belakang worker yang sama */
  ensureOpenCV(function (err) {
    if (id !== latestId) return; /* sudah digantikan deteksi yang lebih baru */
    if (err) {
      self.postMessage({ id: id, type: "opencv-error" });
      return;
    }
    var result = null;
    try {
      result = detectWithOpenCV(self.cv,
        new Uint8ClampedArray(msg.cv.buffer), msg.cv.w, msg.cv.h);
    } catch (e) { result = null; }
    if (id !== latestId) return;
    self.postMessage({ id: id, type: "opencv", result: result,
      engineSource: openCvSource });
  });
};
