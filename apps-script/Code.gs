/**
 * PyClass — Google Apps Script Web App (PRD §10, §11, §12).
 *
 * Satu-satunya komponen server. Tugasnya tiga:
 *   1. Menyajikan soal TANPA kunci jawaban ke browser murid.
 *   2. Menilai keluaran yang dikirim balik browser dengan kunci di sheet _Bank.
 *   3. Menulis hasilnya ke sheet nilai kelas yang sesuai.
 *
 * Pemasangan:
 *   1. Buka spreadsheet guru → Extensions → Apps Script, tempel berkas ini.
 *   2. Jalankan `siapkanSpreadsheet()` sekali untuk membuat seluruh sheet.
 *   3. Project Settings → Script Properties → tambahkan `PIN_GURU`.
 *   4. Deploy → New deployment → Web app
 *        Execute as: Me    Who has access: Anyone
 *   5. Salin URL /exec ke VITE_API_URL pada aplikasi front-end.
 */

var PIN_PROPERTY = 'PIN_GURU';
var KELAS = ['XA', 'XB', 'XC', 'XD'];
/**
 * Nilai kolom Kelas di _Sesi untuk sesi yang berlaku bagi SEMUA kelas. Dipakai
 * saat empat kelas ujian bersamaan: satu kode sesi dan satu kode keluar untuk
 * semuanya. Nilai murid tetap masuk ke sheet kelasnya sendiri.
 */
var KELAS_SEMUA = 'SEMUA';

/**
 * TERM QUIZ 1 2026/2027 — penilaian tanpa kode sesi.
 *
 * Murid masuk dari menu di beranda hanya dengan nama, kelas, dan NIS; kode
 * sesinya tetap dan sudah tertanam di situs. Baris sesinya dibuat otomatis di
 * _Sesi pada akses pertama, sehingga papan pantau, kode keluar, rekap, dan
 * tombol Tutup sesi di halaman guru bekerja seperti sesi biasa.
 *
 * Jam buka diperiksa DI SINI dengan jam server Google, bukan jam HP murid:
 * mengubah jam perangkat tidak membuka soal lebih awal. Sesi berakhir saat guru
 * menekan Tutup sesi; untuk membukanya lagi, hapus barisnya di _Sesi.
 */
var TERM_KHUSUS = {
  kode: 'TQ1-2627',
  paket: 'term-1-2627',
  judul: 'TERM QUIZ 1 2026/2027',
  durasiMenit: 75,
  buka: new Date('2026-09-29T11:14:00+07:00'),
  labelBuka: 'Selasa, 29 September 2026 pukul 11.14 WIB',
  // Diambil dari seluruh soal berjenis termquiz di _Bank, diacak per NIS.
  komposisi: [['mudah', 7], ['sedang', 5], ['sulit', 3]]
};

/** Pre-FE: latihan sebelum FE, langsung terbuka sampai guru menutupnya. Pembahasan tampil setelah kirim. */
var PRE_FE = {
  kode: 'PREFE-2627',
  paket: 'pre-fe',
  judul: 'PRE-FE 2026/2027',
  durasiMenit: 120,
  buka: new Date('2026-11-29T00:00:00+07:00'),
  labelBuka: 'Minggu, 29 November 2026',
  tutup: new Date('2026-11-30T21:00:00+07:00'),
  labelTutup: '21.00 WIB, Senin 30 November 2026',
  // Murid yang mulai sebelum jam tutup tetap boleh mengirim sampai durasinya habis.
  toleransiKirimMenit: 120,
  // Pembahasan hanya dikirim bila sekurangnya sekian soal benar-benar dikerjakan.
  minimalPembahasan: 5
};

/** FE: hanya dapat dikerjakan Selasa, 1 Desember 2026 pukul 10.00–12.00 WIB. */
var FE = {
  kode: 'FE-2627',
  paket: 'fe',
  judul: 'FE 2026/2027',
  durasiMenit: 120,
  buka: new Date('2026-12-01T10:00:00+07:00'),
  labelBuka: 'Selasa, 1 Desember 2026 pukul 10.00 WIB',
  tutup: new Date('2026-12-01T12:00:00+07:00'),
  labelTutup: '12.00 WIB'
};

/** Semua sesi yang dibuka dari menu beranda tanpa kode sesi. */
var SESI_KHUSUS = [TERM_KHUSUS, PRE_FE, FE];

/** Kiriman jawaban masih diterima sebentar setelah jam tutup: menjalankan uji dan mengirim butuh waktu. */
var TOLERANSI_KIRIM_MENIT = 15;

function cariKhusus(kode) {
  for (var i = 0; i < SESI_KHUSUS.length; i++) {
    if (String(kode) === SESI_KHUSUS[i].kode) return SESI_KHUSUS[i];
  }
  return null;
}

function sesiKhusus(kode) { return cariKhusus(kode) !== null; }

/** Pesan penolakan bila sesi khusus belum dibuka atau sudah ditutup; null bila boleh. */
function tolakDiLuarJadwal(kode, toleransiMenit) {
  var k = cariKhusus(kode);
  if (!k) return null;
  var sekarang = new Date().getTime();
  if (sekarang < k.buka.getTime()) return k.judul + ' baru dibuka ' + k.labelBuka + '.';
  if (k.tutup && sekarang >= k.tutup.getTime() + (toleransiMenit || 0) * 60000) {
    return k.judul + ' sudah ditutup pukul ' + k.labelTutup + '.';
  }
  return null;
}

/**
 * Membuat baris sesi khusus di _Sesi bila belum ada. Aman dipanggil berulang.
 * Baris baru dibuat setelah jam buka, supaya kartu sesi di halaman guru tidak
 * menampilkan FE berhari-hari sebelum hari H.
 */
function pastikanSesiKhusus(k) {
  if (new Date() < k.buka) return;
  var sheet = sheetSesi();
  var data = sheet.getDataRange().getValues();
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][0]) === k.kode) return;
  }
  var kodeKeluar = String(Math.floor(100000 + Math.random() * 900000));
  sheet.appendRow([
    k.kode, KELAS_SEMUA, k.paket, jenisPaket(k.paket), k.judul,
    k.durasiMenit, k.buka, '', 'berjalan', kodeKeluar
  ]);
  catatLog('sesi', k.judul + ' dibuat otomatis (kode ' + k.kode + ')');
}

/**
 * Susunan kolom sheet nilai untuk n soal. Ujian & kuis memakai n = 10 (kuis
 * hanya mengisi 5 kolom pertama); Pra-Term Quiz memakai n = 20. Kolom sesudah
 * blok nilai soal ikut bergeser mengikuti n, jadi pembacaan indeksnya WAJIB
 * lewat posisiKolom() — jangan menulis angka indeks langsung.
 *
 * Untuk n = 10 hasilnya identik dengan susunan lama, sehingga sheet Ujian dan
 * Kuis yang sudah berisi data tidak berubah sama sekali.
 */
function kolomNilai(n) {
  var k = ['Timestamp', 'NIS', 'Nama', 'Paket', 'Kode Sesi', 'Nilai Akhir', 'Test Lulus / Total'];
  for (var i = 1; i <= n; i++) k.push('Nilai Soal ' + i);
  k.push('Durasi (menit)', 'Pindah Tab', 'Status', 'Kode Konfirmasi');
  for (var j = 1; j <= n; j++) k.push('Kode Soal ' + j);
  return k;
}

/** Indeks kolom (0-based) sesudah blok nilai soal, pada sheet dengan n soal. */
function posisiKolom(n) {
  return { durasi: 7 + n, pindahTab: 8 + n, status: 9 + n, konfirmasi: 10 + n };
}

var KOLOM_BANK = [
  'id', 'unit', 'jenis', 'grup', 'tingkat', 'bobot', 'judul', 'deskripsi',
  'contohInput', 'contohOutput', 'inputTersembunyi', 'outputKunci', 'kodeReferensi', 'kodeAwal', 'pembahasan'
];

/**
 * Kolom J (Kode Keluar) dipakai aplikasi Android: murid hanya boleh menutup
 * aplikasi setelah guru mengetikkan kode ini. Kode TIDAK PERNAH dikirim ke
 * perangkat murid — yang dikirim hanya jawaban cocok atau tidak.
 */
var KOLOM_SESI = [
  'Kode Sesi', 'Kelas', 'Paket', 'Jenis', 'Judul', 'Durasi', 'Dibuka', 'Ditutup', 'Status', 'Kode Keluar'
];
var KOL_KODE_KELUAR = 10; // kolom J, 1-based
var KOLOM_LOG = ['Waktu', 'Jenis', 'Keterangan'];

/**
 * Papan pantau ujian yang sedang berjalan. Isinya sementara dan boleh dihapus
 * kapan saja — nilai yang sah tetap ada di sheet kelas.
 * Kolom N (Tambahan Menit) dan Q (Buka Blokir) HANYA ditulis guru; denyut murid
 * tidak menyentuhnya. Kolom P (Diblokir Sampai) ditulis denyut murid.
 */
var KOLOM_PROGRES = [
  'Kode Sesi', 'Kelas', 'NIS', 'Nama', 'Soal Aktif', 'Total Soal', 'Diisi',
  'Lulus Contoh', 'Jalan di Soal Ini', 'Detik di Soal Ini', 'Pindah Tab',
  'Sisa Detik', 'Status', 'Tambahan Menit', 'Diperbarui', 'Diblokir Sampai', 'Buka Blokir',
  'Keluar Layar Penuh'
];
var KOL_TAMBAHAN = 14;    // kolom N, 1-based — ditulis guru
var KOL_DIBLOKIR = 16;    // kolom P — ditulis denyut murid
var KOL_BUKA_BLOKIR = 17; // kolom Q — ditulis guru, dibaca denyut murid
var KOL_LAYAR_PENUH = 18; // kolom R — ditulis denyut murid

/**
 * Satu baris per kejadian mencurigakan selama ujian: keluar layar penuh, lama
 * di luar layar penuh, pindah tab, diblokir, dan percobaan salin-tempel.
 * "Waktu Kejadian" menurut perangkat murid; "Diterima" menurut server.
 */
var KOLOM_KECURANGAN = [
  'Waktu Kejadian', 'Diterima', 'Kode Sesi', 'Kelas', 'NIS', 'Nama', 'Jenis', 'Ke-', 'Keterangan', 'Perangkat'
];

// ─────────────────────────────── Router ───────────────────────────────

function doGet(e) {
  var aksi = (e.parameter.action || '').toString();
  try {
    switch (aksi) {
      case 'soal':     return json(aksiSoal(e.parameter));
      case 'sesi':     return json(aksiSesi(e.parameter));
      case 'sesiKelas':return json(aksiSesiKelas(e.parameter));
      case 'rekap':    return json(aksiRekap(e.parameter));
      case 'pantau':   return json(aksiPantau(e.parameter));
      case 'cekPin':   return json(aksiCekPin(e.parameter));
      default:         return json({ ok: false, pesan: 'Aksi tidak dikenal: ' + aksi });
    }
  } catch (err) {
    catatLog('error', aksi + ' — ' + err);
    return json({ ok: false, pesan: String(err.message || err) });
  }
}

function doPost(e) {
  var aksi = (e.parameter.action || '').toString();
  var badan = {};
  try {
    badan = JSON.parse(e.postData.contents);
  } catch (err) {
    return json({ ok: false, pesan: 'Isi permintaan bukan JSON yang sah' });
  }
  try {
    switch (aksi) {
      case 'nilai':       return json(aksiNilai(badan));
      case 'denyut':      return json(aksiDenyut(badan));
      case 'bukaSesi':    return json(aksiBukaSesi(badan));
      case 'tutupSesi':   return json(aksiTutupSesi(badan));
      case 'tambahWaktu': return json(aksiTambahWaktu(badan));
      case 'bukaBlokir':  return json(aksiBukaBlokir(badan));
      case 'kodeKeluar':  return json(aksiKodeKeluar(badan));
      case 'kecurangan':  return json(aksiKecurangan(badan));
      case 'keluarDarurat': return json(aksiKeluarDarurat(badan));
      default:          return json({ ok: false, pesan: 'Aksi tidak dikenal: ' + aksi });
    }
  } catch (err) {
    catatLog('error', aksi + ' — ' + err);
    return json({ ok: false, pesan: String(err.message || err) });
  }
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ─────────────────────────────── Aksi murid ───────────────────────────────

/**
 * GET ?action=soal&sesi=482913&nis=12345
 * Mengembalikan deskripsi soal, test contoh, dan HANYA INPUT test tersembunyi.
 * outputKunci dan kodeReferensi tidak pernah ikut (PRD §10).
 */
function aksiSoal(p) {
  var belum = tolakDiLuarJadwal(p.sesi);
  if (belum) return { ok: false, pesan: belum };
  var sesi = cariSesi(p.sesi);
  if (!sesi || sesi.status !== 'berjalan') {
    return { ok: false, pesan: 'Sesi tidak ditemukan atau sudah ditutup' };
  }
  // FE hanya sekali: tanpa ini, murid bisa masuk lagi dari browser lain dengan NIS
  // yang sama, memperbaiki soal yang gagal di percobaan pertama, lalu menimpa nilainya.
  // Kiriman ulang karena jaringan tetap diterima: itu tidak meminta soal lagi.
  if (sesi.paket === FE.paket && sudahMengumpulkan(sesi, String(p.nis || ''))) {
    return { ok: false, pesan: 'NIS ' + p.nis + ' sudah mengumpulkan ' + sesi.judul + '. FE hanya dapat dikerjakan sekali.' };
  }
  var soal = susunSoal(sesi, String(p.nis || ''));
  return {
    ok: true,
    paket: sesi.paket,
    judul: sesi.judul,
    subjudul: '',
    jenis: sesi.jenis,
    durasiMenit: sesi.durasiMenit,
    soal: soal.map(function (s) {
      return {
        id: s.id,
        judul: s.judul,
        unit: s.unit,
        bobot: s.bobot,
        deskripsi: s.deskripsi,
        contoh: s.contoh,
        inputTersembunyi: s.inputTersembunyi,
        kodeAwal: s.kodeAwal
      };
    })
  };
}

function aksiSesi(p) {
  var belum = tolakDiLuarJadwal(p.kode);
  if (belum) return { ok: false, pesan: belum };
  var sesi = cariSesi(p.kode);
  if (!sesi) return { ok: false, pesan: 'Sesi tidak ditemukan atau sudah ditutup' };
  return objekSesi(sesi);
}

/**
 * POST ?action=nilai
 * Menerima keluaran hasil eksekusi kode murid, mencocokkannya dengan kunci di
 * _Bank, lalu menulis satu baris ke sheet nilai kelas.
 */
function aksiNilai(b) {
  var khusus = cariKhusus(b.sesi);
  var belum = tolakDiLuarJadwal(b.sesi, (khusus && khusus.toleransiKirimMenit) || TOLERANSI_KIRIM_MENIT);
  if (belum) return { ok: false, pesan: belum };
  var sesi = cariSesi(b.sesi);
  if (!sesi || sesi.status !== 'berjalan') {
    catatLog('tolak', 'Submisi NIS ' + b.nis + ' — sesi ' + b.sesi + ' tidak aktif');
    return { ok: false, pesan: 'Sesi tidak ditemukan atau sudah ditutup' };
  }
  if (KELAS.indexOf(b.kelas) === -1) {
    return { ok: false, pesan: 'Kelas tidak dikenal: ' + b.kelas };
  }
  // Sesi satu kelas hanya menerima kelas itu. Sesi SEMUA menerima kelas mana pun,
  // dan barisnya tetap masuk ke sheet kelas yang dipilih murid.
  if (sesi.kelas !== KELAS_SEMUA && sesi.kelas !== b.kelas) {
    catatLog('tolak', 'Submisi NIS ' + b.nis + ' kelas ' + b.kelas + ' — sesi ' + b.sesi + ' milik kelas ' + sesi.kelas);
    return { ok: false, pesan: 'Sesi ini dibuka untuk kelas ' + sesi.kelas + ', bukan ' + b.kelas + '.' };
  }

  // Jenis dan paket diambil dari sesi di server, bukan dari kiriman browser:
  // keduanya menentukan sheet tujuan dan kunci penimpaan baris.
  b.jenis = sesi.jenis;
  b.paket = sesi.paket;

  var bank = petaBank();

  // Soal yang dinilai adalah soal yang memang diberikan kepada murid ini,
  // disusun ulang di server dari NIS dan kode sesi — bukan daftar kiriman
  // browser. Tanpa ini, murid yang paham DevTools bisa membuang soal yang
  // salah dari kirimannya dan tetap mendapat 100. Soal yang tidak dikirim
  // bernilai 0; soal di luar daftar diabaikan.
  var diberikan = susunSoal(sesi, String(b.nis || ''));
  var kiriman = {};
  for (var q = 0; q < (b.jawaban || []).length; q++) {
    if (b.jawaban[q] && b.jawaban[q].soalId) kiriman[b.jawaban[q].soalId] = b.jawaban[q];
  }
  b.jawaban = diberikan.map(function (s) {
    return kiriman[s.id] || { soalId: s.id, output: [], kode: '' };
  });
  // TERM QUIZ mencampur soal Pra-Term (bobot 5) dan Term Quiz 1 (bobot 1);
  // semua soalnya dihitung sama berat.
  var bobotSama = sesiKhusus(sesi.kode);

  var perSoal = [];
  var lulusTotal = 0;
  var testTotal = 0;
  var bobotTotal = 0;
  var nilaiBerbobot = 0;
  var dikerjakan = 0;

  for (var i = 0; i < b.jawaban.length; i++) {
    var jw = b.jawaban[i];
    var soal = bank[jw.soalId];
    if (!soal) {
      catatLog('tolak', 'Soal tak dikenal pada submisi: ' + jw.soalId);
      continue;
    }
    var kunci = soal.outputKunci;
    var lulus = 0;
    // "Dikerjakan" = kodenya diubah dari kode awal (sama dengan aturan di layar ujian).
    var kodeMurid = String(jw.kode || '').trim();
    if (kodeMurid !== '' && kodeMurid !== String(soal.kodeAwal || '').trim()) dikerjakan++;
    // Waktu habis saat murid masih diblokir anti-cheat: progres dianggap hangus.
    // Nilai dipaksa 0, termasuk soal yang kuncinya kebetulan keluaran kosong.
    if (b.status !== 'diblokir') {
      for (var k = 0; k < kunci.length; k++) {
        var keluaran = (jw.output && jw.output[k]) || '';
        if (normalisasi(keluaran) === normalisasi(kunci[k])) lulus++;
      }
    }
    var nilaiSoal = kunci.length === 0 ? 0 : Math.round((lulus / kunci.length) * 100);
    var rincian = { soalId: soal.id, judul: soal.judul, lulus: lulus, total: kunci.length, nilai: nilaiSoal };
    // Pembahasan Pre-FE baru dikirim di sini, setelah jawaban dinilai.
    if (sesi.paket === PRE_FE.paket && soal.pembahasan) rincian.pembahasan = soal.pembahasan;
    perSoal.push(rincian);
    lulusTotal += lulus;
    testTotal += kunci.length;
    var bobot = bobotSama ? 1 : soal.bobot;
    bobotTotal += bobot;
    nilaiBerbobot += nilaiSoal * bobot;
  }

  // Pembahasan Pre-FE tertahan bila soal yang dikerjakan kurang dari batas minimal.
  var pembahasanTerkunci = null;
  if (sesi.paket === PRE_FE.paket && dikerjakan < PRE_FE.minimalPembahasan) {
    for (var p = 0; p < perSoal.length; p++) delete perSoal[p].pembahasan;
    pembahasanTerkunci = { dikerjakan: dikerjakan, minimal: PRE_FE.minimalPembahasan };
  }

  var nilai = bobotTotal === 0 ? 0 : Math.round(nilaiBerbobot / bobotTotal);
  var konfirmasi = kodeKonfirmasi(b.nis + '|' + b.sesi + '|' + b.paket);

  tulisBarisNilai(b, nilai, lulusTotal, testTotal, perSoal, konfirmasi);

  var perluDiulang = [];
  for (var j = 0; j < perSoal.length; j++) {
    if (perSoal[j].nilai < 60) {
      var unit = bank[perSoal[j].soalId].unit;
      if (perluDiulang.indexOf(unit) === -1) perluDiulang.push(unit);
    }
  }

  return {
    ok: true,
    nilai: nilai,
    testLulus: lulusTotal,
    testTotal: testTotal,
    perSoal: perSoal,
    konfirmasi: konfirmasi,
    perluDiulang: perluDiulang,
    pembahasanTerkunci: pembahasanTerkunci
  };
}

/**
 * POST ?action=denyut
 * Kabar berkala dari murid yang sedang mengerjakan, supaya guru bisa memantau
 * kelas tanpa menunggu submisi. Balasannya membawa `tambahanMenit` — satu
 * perjalanan bolak-balik dipakai untuk dua keperluan sekaligus.
 *
 * Sengaja memakai tryLock, bukan waitLock: kalau 36 murid berdenyut hampir
 * bersamaan, lebih baik satu kabar dilewati daripada permintaan menumpuk.
 * Data ini hanya informatif — denyut berikutnya akan menyusul 45 detik lagi.
 */
function aksiDenyut(b) {
  var sesi = cariSesi(b.sesi);
  if (!sesi) return { ok: false, pesan: 'Sesi tidak ditemukan' };

  var kunci = LockService.getScriptLock();
  if (!kunci.tryLock(5000)) {
    return { ok: true, dilewati: true, tambahanMenit: 0, bukaBlokirKe: 0 };
  }
  try {
    var sheet = sheetProgres();
    var data = sheet.getDataRange().getValues();
    var baris = [
      String(b.sesi), b.kelas, String(b.nis), b.nama,
      Number(b.soalAktif) || 0, Number(b.totalSoal) || 0, Number(b.diisi) || 0,
      Number(b.lulusContoh) || 0, Number(b.jalanSoalAktif) || 0,
      Number(b.detikSoalAktif) || 0, Number(b.pindahTab) || 0,
      Number(b.sisaDetik) || 0, b.status || 'mengerjakan'
    ];

    var diblokir = b.diblokirSampai ? new Date(Number(b.diblokirSampai)) : '';
    for (var r = 1; r < data.length; r++) {
      if (String(data[r][0]) === String(b.sesi) && String(data[r][2]) === String(b.nis)) {
        // Kolom A–M dan P milik denyut; N (Tambahan Menit) dan Q (Buka Blokir)
        // milik guru, jangan disentuh.
        sheet.getRange(r + 1, 1, 1, baris.length).setValues([baris]);
        sheet.getRange(r + 1, KOL_TAMBAHAN + 1).setValue(new Date());
        sheet.getRange(r + 1, KOL_DIBLOKIR).setValue(diblokir);
        sheet.getRange(r + 1, KOL_LAYAR_PENUH).setValue(Number(b.keluarLayarPenuh) || 0);
        return {
          ok: true,
          tambahanMenit: Number(data[r][KOL_TAMBAHAN - 1]) || 0,
          bukaBlokirKe: Number(data[r][KOL_BUKA_BLOKIR - 1]) || 0
        };
      }
    }
    sheet.appendRow(baris.concat([0, new Date(), diblokir, 0, Number(b.keluarLayarPenuh) || 0]));
    return { ok: true, tambahanMenit: 0, bukaBlokirKe: 0 };
  } finally {
    kunci.releaseLock();
  }
}

// ─────────────────────────────── Aksi guru ───────────────────────────────

function pastikanPin(pin) {
  var benar = PropertiesService.getScriptProperties().getProperty(PIN_PROPERTY);
  if (!benar) throw new Error('PIN_GURU belum diatur di Script Properties');
  if (String(pin) !== String(benar)) throw new Error('PIN tidak cocok');
}

function aksiCekPin(p) {
  pastikanPin(p.pin);
  return { ok: true };
}

function aksiBukaSesi(b) {
  pastikanPin(b.pin);
  if (KELAS.indexOf(b.kelas) === -1 && b.kelas !== KELAS_SEMUA) {
    return { ok: false, pesan: 'Kelas tidak dikenal' };
  }

  var sheet = sheetSesi();
  var data = sheet.getDataRange().getValues();
  // Tutup sesi berjalan yang kelasnya beririsan. Sesi SEMUA beririsan dengan
  // semua kelas, jadi satu murid tidak pernah punya dua kode sesi yang sah.
  for (var r = 1; r < data.length; r++) {
    var beririsan = data[r][1] === b.kelas || data[r][1] === KELAS_SEMUA || b.kelas === KELAS_SEMUA;
    // Sesi tanpa kode (TERM QUIZ, Pre-FE, FE) berjalan terpisah dan hanya ditutup guru secara langsung;
    // membuka kuis kelas lain tidak boleh mematikannya.
    if (sesiKhusus(data[r][0])) continue;
    if (beririsan && data[r][8] === 'berjalan') {
      sheet.getRange(r + 1, 8).setValue(new Date());
      sheet.getRange(r + 1, 9).setValue('ditutup');
    }
  }

  var jenis = jenisPaket(b.paket);
  var kode = String(Math.floor(100000 + Math.random() * 900000));
  // Kode keluar dibuat berbeda dari kode sesi supaya murid tidak bisa menebaknya
  // dari kode yang ditulis di papan tulis.
  var kodeKeluar = String(Math.floor(100000 + Math.random() * 900000));
  while (kodeKeluar === kode) kodeKeluar = String(Math.floor(100000 + Math.random() * 900000));
  sheet.appendRow([
    kode, b.kelas, b.paket, jenis, judulPaket(b.paket),
    b.durasiMenit, new Date(), '', 'berjalan', kodeKeluar
  ]);

  return {
    ok: true, kode: kode, kelas: b.kelas, paket: b.paket, jenis: jenis,
    judul: judulPaket(b.paket), durasiMenit: b.durasiMenit, kodeKeluar: kodeKeluar,
    dibukaPada: Date.now(), ditutupPada: null, status: 'berjalan'
  };
}

function aksiTutupSesi(b) {
  pastikanPin(b.pin);
  var sheet = sheetSesi();
  var data = sheet.getDataRange().getValues();
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][0]) === String(b.kode)) {
      sheet.getRange(r + 1, 8).setValue(new Date());
      sheet.getRange(r + 1, 9).setValue('ditutup');
      return { ok: true };
    }
  }
  return { ok: false, pesan: 'Sesi tidak ditemukan' };
}

/**
 * POST ?action=kodeKeluar
 * Dipanggil aplikasi Android saat murid minta menutup aplikasi sebelum selesai.
 * Guru yang mengetik kodenya di perangkat murid.
 *
 * TANPA PIN, karena yang memanggil adalah HP murid. Karena itu kodenya hanya
 * DIBANDINGKAN di server; baik kode benar maupun salah, isinya tidak pernah ikut
 * dalam jawaban. Setiap percobaan dicatat di _Log.
 */
function aksiKodeKeluar(b) {
  var data = sheetSesi().getDataRange().getValues();
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][0]) !== String(b.sesi)) continue;
    if (data[r][8] !== 'berjalan') return { ok: false, pesan: 'Sesi ini sudah ditutup guru.' };

    var benar = data[r][KOL_KODE_KELUAR - 1];
    if (!benar) {
      return { ok: false, pesan: 'Sesi ini dibuka sebelum kode keluar ada. Guru perlu membuka sesi baru.' };
    }
    if (String(benar).trim() !== String(b.kode || '').trim()) {
      catatLog('tolak', 'Kode keluar salah — sesi ' + b.sesi + ', NIS ' + b.nis);
      return { ok: false, pesan: 'Kode keluar salah.' };
    }

    tandaiStatusProgres(b.sesi, b.nis, 'keluar');
    catatLog('keluar', 'Sesi ' + b.sesi + ' — ' + b.nis + ' keluar aplikasi dengan izin guru');
    return { ok: true };
  }
  return { ok: false, pesan: 'Sesi tidak ditemukan.' };
}

/**
 * POST ?action=kecurangan
 * Dipanggil browser murid (tanpa PIN) untuk mencatat kejadian mencurigakan.
 * Beberapa kejadian dikirim sekaligus dan ditulis dalam satu setValues, supaya
 * 36 murid yang berkali-kali keluar layar penuh tidak saling menunggu lama.
 * Gagal mengambil kunci = jawaban gagal; browser menyimpan antreannya dan
 * mengirim ulang, jadi tidak ada catatan yang hilang.
 */
function aksiKecurangan(b) {
  var sesi = cariSesi(b.sesi);
  if (!sesi) return { ok: false, pesan: 'Sesi tidak ditemukan' };
  var kejadian = (b.kejadian || []).slice(0, 50);
  if (kejadian.length === 0) return { ok: true, dicatat: 0 };

  var kunci = LockService.getScriptLock();
  if (!kunci.tryLock(8000)) return { ok: false, pesan: 'Server sibuk, dicoba lagi' };
  try {
    var sheet = sheetKecurangan();
    var diterima = new Date();
    var baris = kejadian.map(function (k) {
      return [
        new Date(Number(k.ts) || diterima.getTime()), diterima,
        String(b.sesi), String(b.kelas || ''), String(b.nis || ''), String(b.nama || '').slice(0, 80),
        String(k.jenis || '').slice(0, 40), Number(k.ke) || '', String(k.keterangan || '').slice(0, 200),
        String(b.perangkat || '').slice(0, 100)
      ];
    });
    sheet.getRange(sheet.getLastRow() + 1, 1, baris.length, KOLOM_KECURANGAN.length).setValues(baris);
    return { ok: true, dicatat: baris.length };
  } finally {
    kunci.releaseLock();
  }
}

/**
 * POST ?action=keluarDarurat
 * Jalur cadangan aplikasi Android saat jaringan mati: murid menahan tombol
 * keluar 10 detik, alarm berbunyi, dan kejadiannya dikirim ke sini begitu
 * jaringan pulih. Tidak ada kode yang diperiksa — ini catatan, bukan izin.
 */
function aksiKeluarDarurat(b) {
  tandaiStatusProgres(b.sesi, b.nis, 'keluar-darurat');
  catatLog('keluar', 'Sesi ' + b.sesi + ' — ' + b.nis + ' keluar darurat tanpa kode: ' + (b.alasan || 'tanpa keterangan'));
  return { ok: true };
}

/** Menulis status murid di _Progres tanpa menyentuh kolom lain. */
function tandaiStatusProgres(sesi, nis, status) {
  var sheet = sheetProgres();
  var data = sheet.getDataRange().getValues();
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][0]) === String(sesi) && String(data[r][2]) === String(nis)) {
      sheet.getRange(r + 1, 13).setValue(status);
      sheet.getRange(r + 1, 15).setValue(new Date());
      return true;
    }
  }
  return false;
}

/**
 * Keadaan sesi TERM QUIZ untuk halaman guru. Kartu sesi hanya menampilkan satu
 * sesi (yang terbaru), jadi saat guru membuka sesi lain — misalnya uji coba —
 * halaman guru tetap perlu tahu bahwa TERM QUIZ masih berjalan.
 */
function statusTermQuiz(data) {
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][0]) === TERM_KHUSUS.kode) return { kode: TERM_KHUSUS.kode, status: String(data[r][8]) };
  }
  return null;
}

function aksiSesiKelas(p) {
  pastikanPin(p.pin);
  SESI_KHUSUS.forEach(pastikanSesiKhusus);
  var data = sheetSesi().getDataRange().getValues();
  for (var r = data.length - 1; r >= 1; r--) {
    if ((data[r][1] === p.kelas || data[r][1] === KELAS_SEMUA) && data[r][8] === 'berjalan') {
      var s = barisKeSesi(data[r]);
      var hasil = objekSesi(s);
      // Aksi ini meminta PIN, jadi kode keluar boleh ikut untuk halaman guru.
      hasil.kodeKeluar = s.kodeKeluar || '';
      hasil.termQuiz = statusTermQuiz(data);
      return hasil;
    }
  }
  return { ok: false, pesan: 'Belum ada sesi berjalan untuk kelas ini' };
}

/**
 * GET ?action=pantau&sesi=...&pin=...
 * Papan pantau kelas saat ujian berlangsung.
 */
function aksiPantau(p) {
  pastikanPin(p.pin);
  var data = sheetProgres().getDataRange().getValues();
  var baris = [];
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][0]) !== String(p.sesi)) continue;
    baris.push({
      kelas: String(data[r][1] || ''),
      nis: String(data[r][2]),
      nama: data[r][3],
      soalAktif: Number(data[r][4]) || 0,
      totalSoal: Number(data[r][5]) || 0,
      diisi: Number(data[r][6]) || 0,
      lulusContoh: Number(data[r][7]) || 0,
      jalanSoalAktif: Number(data[r][8]) || 0,
      detikSoalAktif: Number(data[r][9]) || 0,
      pindahTab: Number(data[r][10]) || 0,
      sisaDetik: Number(data[r][11]) || 0,
      status: data[r][12],
      tambahanMenit: Number(data[r][13]) || 0,
      diperbaruiPada: data[r][14] ? new Date(data[r][14]).getTime() : null,
      diblokirSampai: data[r][KOL_DIBLOKIR - 1] ? new Date(data[r][KOL_DIBLOKIR - 1]).getTime() : null,
      keluarLayarPenuh: Number(data[r][KOL_LAYAR_PENUH - 1]) || 0
    });
  }
  baris.sort(function (a, b) { return a.nama < b.nama ? -1 : 1; });
  return { ok: true, baris: baris };
}

/**
 * POST ?action=tambahWaktu
 * Menambah menit untuk satu murid, atau seluruh kelas bila nis = "SEMUA".
 * Murid menerimanya pada denyut berikutnya (paling lama 45 detik).
 */
function aksiTambahWaktu(b) {
  pastikanPin(b.pin);
  var menit = Number(b.menit) || 0;
  if (menit === 0) return { ok: false, pesan: 'Jumlah menit tidak boleh nol' };

  var sheet = sheetProgres();
  var data = sheet.getDataRange().getValues();
  var kena = 0;
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][0]) !== String(b.sesi)) continue;
    if (String(b.nis) !== 'SEMUA' && String(data[r][2]) !== String(b.nis)) continue;
    var sekarang = Number(data[r][KOL_TAMBAHAN - 1]) || 0;
    sheet.getRange(r + 1, KOL_TAMBAHAN).setValue(sekarang + menit);
    kena++;
  }
  if (kena === 0) {
    return { ok: false, pesan: 'Murid itu belum terpantau di sesi ini — ia baru muncul setelah denyut pertama.' };
  }
  catatLog('waktu', 'Sesi ' + b.sesi + ' — ' + b.nis + ' ditambah ' + menit + ' menit (' + kena + ' baris)');
  return { ok: true, kena: kena };
}

/**
 * POST ?action=bukaBlokir
 * Guru mengakhiri blokir anti-cheat seorang murid lebih awal. Yang diubah hanya
 * nomor urut di kolom Q; murid membandingkannya dengan miliknya pada denyut
 * berikutnya lalu mengakhiri blokir — dan jawabannya tetap dikosongkan.
 */
function aksiBukaBlokir(b) {
  pastikanPin(b.pin);
  var sheet = sheetProgres();
  var data = sheet.getDataRange().getValues();
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][0]) === String(b.sesi) && String(data[r][2]) === String(b.nis)) {
      var ke = (Number(data[r][KOL_BUKA_BLOKIR - 1]) || 0) + 1;
      sheet.getRange(r + 1, KOL_BUKA_BLOKIR).setValue(ke);
      catatLog('blokir', 'Sesi ' + b.sesi + ' — blokir ' + b.nis + ' dibuka guru (ke-' + ke + ')');
      return { ok: true, ke: ke };
    }
  }
  return { ok: false, pesan: 'Murid itu belum terpantau di sesi ini.' };
}

function aksiRekap(p) {
  pastikanPin(p.pin);
  var sheet = sheetNilai(p.kelas, p.jenis);
  var data = sheet.getDataRange().getValues();
  var kol = posisiKolom(slotSoal(p.jenis));
  var baris = [];
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][4]) !== String(p.sesi)) continue;
    baris.push({
      nama: data[r][2],
      nis: String(data[r][1]),
      nilai: data[r][5],
      testLulus: data[r][6],
      durasiMenit: data[r][kol.durasi],
      pindahTab: data[r][kol.pindahTab],
      status: data[r][kol.status],
      konfirmasi: data[r][kol.konfirmasi]
    });
  }
  baris.sort(function (a, b) { return a.nama < b.nama ? -1 : 1; });
  return { ok: true, baris: baris };
}

// ─────────────────────────────── Bank soal ───────────────────────────────

function petaBank() {
  var data = sheetBank().getDataRange().getValues();
  var kepala = data[0];
  var idx = {};
  for (var c = 0; c < kepala.length; c++) idx[kepala[c]] = c;

  var peta = {};
  for (var r = 1; r < data.length; r++) {
    var baris = data[r];
    var id = String(baris[idx.id] || '').trim();
    if (!id) continue;

    var contohInput = pisah(baris[idx.contohInput]);
    var contohOutput = pisah(baris[idx.contohOutput]);
    var inputTersembunyi = pisah(baris[idx.inputTersembunyi]);
    var outputKunci = pisah(baris[idx.outputKunci]);

    // Baris cacat ditolak dan dicatat (mitigasi PRD §15) agar satu baris rusak
    // tidak menggagalkan seluruh ujian.
    if (inputTersembunyi.length !== outputKunci.length) {
      catatLog('bank', 'Baris ' + id + ' dilewati: jumlah inputTersembunyi dan outputKunci tidak sama');
      continue;
    }
    if (contohInput.length !== contohOutput.length) {
      catatLog('bank', 'Baris ' + id + ' dilewati: jumlah contohInput dan contohOutput tidak sama');
      continue;
    }

    var contoh = [];
    for (var i = 0; i < contohInput.length; i++) {
      contoh.push({ input: contohInput[i], output: contohOutput[i] });
    }

    peta[id] = {
      id: id,
      unit: String(baris[idx.unit] || ''),
      jenis: String(baris[idx.jenis] || 'keduanya'),
      grup: String(baris[idx.grup] || id),
      tingkat: String(baris[idx.tingkat] || ''),
      bobot: Number(baris[idx.bobot]) || 10,
      judul: String(baris[idx.judul] || ''),
      deskripsi: String(baris[idx.deskripsi] || ''),
      contoh: contoh,
      inputTersembunyi: inputTersembunyi,
      outputKunci: outputKunci,
      kodeAwal: String(baris[idx.kodeAwal] || ''),
      // Kolom O, hanya diisi untuk soal Pre-FE. Satu langkah per baris.
      pembahasan: idx.pembahasan === undefined ? '' : String(baris[idx.pembahasan] || '')
    };
  }
  return peta;
}

/** Beberapa test dalam satu sel dipisah tanda | (PRD §17). */
function pisah(sel) {
  var teks = sel === null || sel === undefined ? '' : String(sel);
  if (teks === '') return [];
  return teks.split('|');
}

/**
 * Susunan soal untuk seorang murid: satu soal per grup pada paket, dipilih
 * dengan seed dari NIS agar hasilnya konsisten bila murid me-refresh (F-U04).
 */
function susunSoal(sesi, nis) {
  var bank = petaBank();
  if (sesi.paket === TERM_KHUSUS.paket) return susunKomposisi(bank, sesi, nis);
  var posisi = posisiPaket(sesi.paket);
  var hasil = [];
  for (var i = 0; i < posisi.length; i++) {
    var grup = posisi[i];
    var kandidat = [];
    for (var id in bank) {
      if (bank[id].grup === grup) kandidat.push(bank[id]);
    }
    if (kandidat.length === 0) {
      catatLog('bank', 'Grup ' + grup + ' kosong untuk paket ' + sesi.paket);
      continue;
    }
    kandidat.sort(function (a, b) { return a.id < b.id ? -1 : 1; });
    var pilih = seedAngka(nis + '|' + sesi.kode + '|' + grup) % kandidat.length;
    hasil.push(kandidat[pilih]);
  }
  return hasil;
}

/**
 * TERM QUIZ: sejumlah soal per tingkat diambil dari seluruh soal termquiz.
 * Setiap soal diberi nilai acak yang ditentukan NIS + kode sesi + id soal, lalu
 * diambil yang terkecil. Hasilnya tetap sama untuk murid yang sama (aman saat
 * dimuat ulang), berbeda antar murid, dan tidak pernah ada soal kembar.
 * Urutan: mudah, sedang, sulit; di dalam tiap tingkat diurutkan per unit.
 */
function susunKomposisi(bank, sesi, nis) {
  var hasil = [];
  for (var t = 0; t < TERM_KHUSUS.komposisi.length; t++) {
    var tingkat = TERM_KHUSUS.komposisi[t][0];
    var jumlah = TERM_KHUSUS.komposisi[t][1];
    var kandidat = [];
    for (var id in bank) {
      if (bank[id].jenis === 'termquiz' && bank[id].tingkat === tingkat) kandidat.push(bank[id]);
    }
    if (kandidat.length < jumlah) {
      catatLog('bank', TERM_KHUSUS.judul + ': soal ' + tingkat + ' hanya ' + kandidat.length + ', dibutuhkan ' + jumlah);
    }
    kandidat.sort(function (a, b) {
      var sa = adukAngka(nis + '|' + sesi.kode + '|' + a.id);
      var sb = adukAngka(nis + '|' + sesi.kode + '|' + b.id);
      return sa !== sb ? sa - sb : (a.id < b.id ? -1 : 1);
    });
    var terpilih = kandidat.slice(0, jumlah);
    terpilih.sort(function (a, b) {
      if (a.unit !== b.unit) return a.unit < b.unit ? -1 : 1;
      return a.id < b.id ? -1 : 1;
    });
    hasil = hasil.concat(terpilih);
  }
  return hasil;
}

/**
 * Daftar grup per posisi soal. Disimpan di sini (bukan di sheet) karena jarang
 * berubah; menambah VARIAN soal cukup lewat kolom `grup` di _Bank.
 */
/** Pra-Term Quiz: 20 posisi (tq-p1 … tq-p20), soal berbahasa Inggris dari Unit 1–3. */
var POSISI_PRA_TERM = (function () {
  var p = [];
  for (var i = 1; i <= 20; i++) p.push('tq-p' + i);
  return p;
})();

/** Term Quiz 1: 15 posisi (tq2-p1 … tq2-p15), soal berbahasa Inggris dari Unit 1–3. */
var POSISI_TERM_1 = (function () {
  var p = [];
  for (var i = 1; i <= 15; i++) p.push('tq2-p' + i);
  return p;
})();

function posisiPaket(paket) {
  var peta = {
    'uts-ganjil': ['u1-p1', 'u1-p4', 'u2-p1', 'u2-p2', 'u1-p2', 'u2-p5', 'u3-p1', 'u3-p5', 'u3-p2', 'u3-p3'],
    'uas-genap':  ['u1-p3', 'u2-p3', 'u3-p2', 'u4-p2', 'u4-p5', 'u5-p1', 'u6-p1', 'u6-p3', 'u7-p2', 'u7-p4'],
    'pra-term':   POSISI_PRA_TERM,
    'term-1':     POSISI_TERM_1,
    // Remedial TQ: 8 soal tetap (4 mudah, 3 sedang, 1 sulit). Soalnya berjenis
    // "remedial" di _Bank sehingga tidak ikut terambil komposisi acak TERM QUIZ.
    'remedial-tq': ['rm-p1', 'rm-p2', 'rm-p3', 'rm-p4', 'rm-p5', 'rm-p6', 'rm-p7', 'rm-p8'],
    // Uji Materi Unit 4: 7 soal tetap (4 mudah, 2 sedang, 1 sulit), nilainya masuk sheet Kuis.
    'uji-u4': ['u4u-p1', 'u4u-p2', 'u4u-p3', 'u4u-p4', 'u4u-p5', 'u4u-p6', 'u4u-p7'],
    // Pre-FE dan FE: 10 soal tetap (2 Unit 1, 2 Unit 2, 3 Unit 3, 3 Unit 4).
    'pre-fe': ['pf-p01', 'pf-p02', 'pf-p03', 'pf-p04', 'pf-p05', 'pf-p06', 'pf-p07', 'pf-p08', 'pf-p09', 'pf-p10'],
    'fe': ['fe-p01', 'fe-p02', 'fe-p03', 'fe-p04', 'fe-p05', 'fe-p06', 'fe-p07', 'fe-p08', 'fe-p09', 'fe-p10']
  };
  if (peta[paket]) return peta[paket];
  var cocok = /^kuis-(u\d)$/.exec(paket);
  if (cocok) {
    var u = cocok[1];
    return [u + '-p1', u + '-p2', u + '-p3', u + '-p4', u + '-p5'];
  }
  throw new Error('Paket tidak dikenal: ' + paket);
}

function judulPaket(paket) {
  if (paket === 'uts-ganjil') return 'Ujian Tengah Semester';
  if (paket === 'uas-genap') return 'Ujian Akhir Semester';
  if (paket === 'pra-term') return 'Pra-Term Quiz';
  if (paket === 'term-1') return 'Term Quiz 1';
  if (paket === 'remedial-tq') return 'Remedial TQ';
  if (paket === 'uji-u4') return 'Uji Materi Unit 4';
  for (var i = 0; i < SESI_KHUSUS.length; i++) {
    if (paket === SESI_KHUSUS[i].paket) return SESI_KHUSUS[i].judul;
  }
  var cocok = /^kuis-u(\d)$/.exec(paket);
  return cocok ? 'Kuis Unit ' + cocok[1] : paket;
}

/** Jenis penilaian menentukan sheet nilai tujuan. */
function jenisPaket(paket) {
  // Semua term quiz masuk ke sheet "<Kelas> — Term Quiz"; kolom Paket membedakannya.
  // Remedial TQ ikut sheet "<Kelas> — Term Quiz"; kolom Paket membedakannya.
  if (paket === 'pra-term' || paket === 'remedial-tq' || /^term-/.test(paket)) return 'termquiz';
  if (/^kuis-/.test(paket) || paket === 'uji-u4') return 'kuis';
  return 'ujian';
}

/** Banyak kolom "Nilai Soal" / "Kode Soal" di sheet nilai jenis ini. */
function slotSoal(jenis) {
  return jenis === 'termquiz' ? 20 : 10;
}

/** Apakah NIS ini sudah punya baris nilai untuk sesi ini, di sheet kelas mana pun. */
function sudahMengumpulkan(sesi, nis) {
  for (var i = 0; i < KELAS.length; i++) {
    var s = ss().getSheetByName(namaSheetNilai(KELAS[i], sesi.jenis));
    if (!s) continue;
    var data = s.getDataRange().getValues();
    for (var r = 1; r < data.length; r++) {
      if (String(data[r][1]) === nis && String(data[r][3]) === sesi.paket && String(data[r][4]) === String(sesi.kode)) return true;
    }
  }
  return false;
}

function namaSheetNilai(kelas, jenis) {
  var akhiran = jenis === 'kuis' ? 'Kuis' : jenis === 'termquiz' ? 'Term Quiz' : 'Ujian';
  return kelas + ' — ' + akhiran;
}

// ─────────────────────────────── Sheets ───────────────────────────────

function ss() { return SpreadsheetApp.getActiveSpreadsheet(); }

function ambilAtauBuat(nama, kepala) {
  var s = ss().getSheetByName(nama);
  if (!s) {
    s = ss().insertSheet(nama);
    s.appendRow(kepala);
    s.getRange(1, 1, 1, kepala.length).setFontWeight('bold');
    s.setFrozenRows(1);
    s.getRange(1, 1, 1, kepala.length).createFilter();
  }
  return s;
}

function sheetNilai(kelas, jenis) {
  var n = slotSoal(jenis);
  var s = ambilAtauBuat(namaSheetNilai(kelas, jenis), kolomNilai(n));
  // NIS, kode sesi, dan kode konfirmasi berformat teks agar angka 0 di depan
  // tidak hilang. Kolom konfirmasi letaknya bergeser mengikuti jumlah soal.
  var tinggi = s.getMaxRows();
  s.getRange(1, 2, tinggi).setNumberFormat('@');
  s.getRange(1, 5, tinggi).setNumberFormat('@');
  s.getRange(1, posisiKolom(n).konfirmasi + 1, tinggi).setNumberFormat('@');
  return s;
}

function sheetBank() {
  var s = ss().getSheetByName('_Bank');
  if (!s) throw new Error('Sheet _Bank belum ada. Jalankan siapkanSpreadsheet() lebih dulu.');
  return s;
}

function sheetSesi() {
  var s = ambilAtauBuat('_Sesi', KOLOM_SESI);
  // Sheet _Sesi buatan versi sebelumnya belum punya judul kolom J.
  if (s.getLastColumn() < KOLOM_SESI.length) {
    s.getRange(1, 1, 1, KOLOM_SESI.length).setValues([KOLOM_SESI]).setFontWeight('bold');
  }
  return s;
}
function sheetProgres() {
  var s = ambilAtauBuat('_Progres', KOLOM_PROGRES);
  // Sheet _Progres yang dibuat versi sebelumnya belum punya judul kolom P–Q.
  if (s.getLastColumn() < KOLOM_PROGRES.length) {
    s.getRange(1, 1, 1, KOLOM_PROGRES.length).setValues([KOLOM_PROGRES]).setFontWeight('bold');
  }
  return s;
}
function sheetLog()  { return ambilAtauBuat('_Log', KOLOM_LOG); }
function sheetKecurangan() { return ambilAtauBuat('_Kecurangan', KOLOM_KECURANGAN); }

function catatLog(jenis, keterangan) {
  try {
    sheetLog().appendRow([new Date(), jenis, keterangan]);
  } catch (e) {
    // Log tidak boleh menggagalkan permintaan utama.
  }
}

/**
 * Menulis satu baris nilai. LockService dipakai agar 40 murid yang mengirim
 * dalam 1 menit tidak saling menimpa baris (PRD §13 — beban serentak).
 */
function tulisBarisNilai(b, nilai, lulusTotal, testTotal, perSoal, konfirmasi) {
  var kunci = LockService.getScriptLock();
  kunci.waitLock(30000);
  try {
    var sheet = sheetNilai(b.kelas, b.jenis);
    var n = slotSoal(b.jenis);
    var baris = [
      new Date(), String(b.nis), b.nama, b.paket, String(b.sesi),
      nilai, lulusTotal + '/' + testTotal
    ];
    for (var i = 0; i < n; i++) baris.push(perSoal[i] ? perSoal[i].nilai : '');
    baris.push(b.durasiMenit, b.pindahTab, b.status, konfirmasi);
    for (var k = 0; k < n; k++) baris.push(b.jawaban[k] ? b.jawaban[k].kode : '');

    // Submisi ulang (NIS + paket + sesi sama) MENIMPA baris lama (PRD §11).
    var data = sheet.getDataRange().getValues();
    for (var r = 1; r < data.length; r++) {
      if (String(data[r][1]) === String(b.nis) &&
          String(data[r][3]) === String(b.paket) &&
          String(data[r][4]) === String(b.sesi)) {
        sheet.getRange(r + 1, 1, 1, baris.length).setValues([baris]);
        return;
      }
    }
    sheet.appendRow(baris);
  } finally {
    kunci.releaseLock();
  }
}

function cariSesi(kode) {
  if (!kode) return null;
  var khusus = cariKhusus(kode);
  if (khusus) pastikanSesiKhusus(khusus);
  var data = sheetSesi().getDataRange().getValues();
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][0]) === String(kode)) return barisKeSesi(data[r]);
  }
  return null;
}

function barisKeSesi(baris) {
  return {
    kode: String(baris[0]), kelas: baris[1], paket: baris[2], jenis: baris[3],
    judul: baris[4], durasiMenit: Number(baris[5]),
    dibuka: baris[6], ditutup: baris[7], status: baris[8],
    kodeKeluar: baris[9] ? String(baris[9]) : ''
  };
}

function objekSesi(s) {
  return {
    ok: true, kode: s.kode, kelas: s.kelas, paket: s.paket, jenis: s.jenis,
    judul: s.judul, durasiMenit: s.durasiMenit,
    dibukaPada: s.dibuka ? new Date(s.dibuka).getTime() : null,
    ditutupPada: s.ditutup ? new Date(s.ditutup).getTime() : null,
    status: s.status
    // Kode keluar sengaja TIDAK di sini: action=sesi dipanggil murid tanpa PIN.
    // Hanya aksiSesiKelas yang menambahkannya, dan aksi itu meminta PIN.
  };
}

// ─────────────────────────────── Utilitas ───────────────────────────────

/** Spasi di akhir baris & baris kosong di akhir diabaikan (F-U05). */
function normalisasi(teks) {
  return String(teks === null || teks === undefined ? '' : teks)
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(function (b) { return b.replace(/[ \t]+$/, ''); })
    .join('\n')
    .replace(/\n+$/, '');
}

/**
 * seedAngka yang diaduk lagi (finalizer murmur3). seedAngka saja terlalu mirip
 * untuk teks yang hanya beda di ujung, sehingga murid dengan NIS berurutan —
 * yang biasanya duduk bersebelahan — bisa mendapat 15 soal yang persis sama.
 * Hanya dipakai TERM QUIZ; varian soal kuis lain tetap memakai seedAngka supaya
 * sesi yang sedang berjalan tidak berubah soalnya.
 */
function adukAngka(teks) {
  var h = seedAngka(teks);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

function seedAngka(teks) {
  var h = 2166136261;
  for (var i = 0; i < teks.length; i++) {
    h ^= teks.charCodeAt(i);
    h = (h * 16777619) >>> 0;
  }
  return h >>> 0;
}

function kodeKonfirmasi(benih) {
  var abjad = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var h = seedAngka(benih);
  var s = '';
  for (var i = 0; i < 6; i++) {
    h = (h * 1664525 + 1013904223) >>> 0;
    s += abjad.charAt(h % abjad.length);
  }
  return s;
}

// ─────────────────────────── Pemasangan sekali jalan ───────────────────────────

/** Jalankan sekali dari editor Apps Script untuk membuat seluruh sheet. */
function siapkanSpreadsheet() {
  for (var i = 0; i < KELAS.length; i++) {
    sheetNilai(KELAS[i], 'ujian');
    sheetNilai(KELAS[i], 'kuis');
    sheetNilai(KELAS[i], 'termquiz');
  }
  ambilAtauBuat('_Bank', KOLOM_BANK);
  sheetSesi();
  sheetProgres();
  sheetLog();
  ambilAtauBuat('_Rekap', ['NIS', 'Nama', 'Kelas', 'Rata Kuis', 'UTS', 'UAS', 'Nilai Akhir']);
  SpreadsheetApp.getUi().alert('Seluruh sheet PyClass siap. Isi _Bank lalu deploy sebagai Web App.');
}

/**
 * Padanan tombol "Periksa Bank Soal" di sisi server: memeriksa struktur tiap
 * baris _Bank dan melaporkan yang cacat. (Menjalankan kodeReferensi tidak bisa
 * dilakukan di Apps Script — itu dikerjakan halaman guru memakai Pyodide.)
 */
function periksaBankSoal() {
  var data = sheetBank().getDataRange().getValues();
  var kepala = data[0];
  var idx = {};
  for (var c = 0; c < kepala.length; c++) idx[kepala[c]] = c;

  var masalah = [];
  var terlihat = {};
  for (var r = 1; r < data.length; r++) {
    var id = String(data[r][idx.id] || '').trim();
    if (!id) continue;
    if (terlihat[id]) masalah.push('Baris ' + (r + 1) + ': id ganda "' + id + '"');
    terlihat[id] = true;
    if (pisah(data[r][idx.inputTersembunyi]).length !== pisah(data[r][idx.outputKunci]).length) {
      masalah.push('Baris ' + (r + 1) + ' (' + id + '): jumlah inputTersembunyi ≠ outputKunci');
    }
    if (pisah(data[r][idx.contohInput]).length !== pisah(data[r][idx.contohOutput]).length) {
      masalah.push('Baris ' + (r + 1) + ' (' + id + '): jumlah contohInput ≠ contohOutput');
    }
    if (!String(data[r][idx.deskripsi] || '').trim()) {
      masalah.push('Baris ' + (r + 1) + ' (' + id + '): deskripsi kosong');
    }
  }

  SpreadsheetApp.getUi().alert(
    masalah.length === 0
      ? 'Bank soal bersih: ' + (Object.keys(terlihat).length) + ' soal siap dipakai.'
      : masalah.length + ' masalah ditemukan:\n\n' + masalah.join('\n')
  );
}
