/**
 * MODE DEMO — pengganti Apps Script saat VITE_API_URL kosong.
 *
 * Semua yang di sini seharusnya berjalan di server (PRD §10): pemilihan varian
 * soal, penyimpanan sesi, dan terutama PENILAIAN. Di mode demo semuanya
 * dikerjakan di browser dan disimpan di localStorage, jadi kunci jawaban ikut
 * ada di perangkat murid. Itu sebabnya mode ini hanya untuk mencoba aplikasi,
 * bukan untuk ujian sungguhan — UI menandainya dengan lencana "Mode demo".
 */
import { BANK_BY_ID, grupSoal, type SoalBank } from './bankSoal';
import { PAKET_BY_ID, type DefinisiPaket } from './paket';
import { normalisasiKeluaran } from './format';
import { hashSeed, kodeKonfirmasi, mulberry32, pilihAcak } from './rng';
import { baca, daftarKunci, tulis } from './storage';
import { FE, KODE_KHUSUS, PRE_FE, sudahBuka, sudahTutup, TERM_QUIZ, type SesiKhusus } from './termQuiz';

const SESI_KHUSUS: SesiKhusus[] = [TERM_QUIZ, PRE_FE, FE];
/** Sama dengan PRE_FE.minimalPembahasan di Code.gs. */
const PRE_FE_MINIMAL_PEMBAHASAN = 5;
import type {
  BarisPantau, BarisRekap, Denyut, HasilPenilaian, Kelas, KelasSesi, KirimanKecurangan,
  PaketUjian, SesiInfo, Soal, SubmitPayload,
} from './types';

const K_SESI = 'demo:sesi';
const K_KIRIM = 'demo:kirim:';

interface BarisTersimpan extends SubmitPayload {
  ts: number;
  nilai: number;
  testLulus: number;
  testTotal: number;
  konfirmasi: string;
  perSoal: HasilPenilaian['perSoal'];
}

// ── Sesi ─────────────────────────────────────────────────────────────────────

function semuaSesi(): SesiInfo[] {
  return baca<SesiInfo[]>(K_SESI, []);
}

function simpanSesi(daftar: SesiInfo[]): void {
  tulis(K_SESI, daftar);
}

/** Meniru pastikanSesiKhusus di Code.gs: sesi tanpa kode dibuat pada akses pertama setelah jam buka. */
function pastikanSesiKhusus(k: SesiKhusus): void {
  if (!sudahBuka(k)) return;
  const daftar = semuaSesi();
  if (daftar.some((s) => s.kode === k.kode)) return;
  const rand = mulberry32(hashSeed('keluar', k.kode, String(Date.now())));
  daftar.push({
    kode: k.kode, kelas: 'SEMUA', paket: k.paket, jenis: PAKET_BY_ID.get(k.paket)?.jenis ?? 'ujian',
    judul: k.judul, durasiMenit: k.durasiMenit, dibukaPada: k.bukaPada,
    ditutupPada: null, status: 'berjalan', kodeKeluar: String(100000 + Math.floor(rand() * 900000)),
  });
  simpanSesi(daftar);
}

/** Meniru tolakDiLuarJadwal di Code.gs. */
function tolakSebelumBuka(kode: string, toleransiMenit = 0): void {
  const k = SESI_KHUSUS.find((s) => s.kode === kode);
  if (!k) return;
  if (!sudahBuka(k)) throw new Error(`${k.judul} baru dibuka ${k.labelBuka}.`);
  if (sudahTutup(k, Date.now() - toleransiMenit * 60_000)) throw new Error(`${k.judul} sudah ditutup pukul ${k.labelTutup}.`);
}

export function cariSesi(kode: string): SesiInfo | null {
  const khusus = SESI_KHUSUS.find((s) => s.kode === kode);
  if (khusus) pastikanSesiKhusus(khusus);
  const cocok = semuaSesi().filter((s) => s.kode === kode);
  if (cocok.length === 0) return null;
  // Bila ada lebih dari satu (riwayat lama), yang berjalan selalu menang —
  // jangan sampai murid ditolak karena baris tutup yang kebetulan lebih dulu.
  return cocok.find((s) => s.status === 'berjalan') ?? cocok[0];
}

/** Dipakai layar masuk ujian sebelum soal diambil. */
export function cekSesi(kode: string): SesiInfo {
  tolakSebelumBuka(kode);
  const s = cariSesi(kode);
  if (!s) throw new Error(pesanKodeTakDikenal(kode));
  if (s.status !== 'berjalan') {
    throw new Error(`Sesi ${kode} sudah ditutup guru. Mintalah kode sesi yang baru.`);
  }
  return s;
}

export function sesiAktifKelas(kelas: Kelas): SesiInfo | null {
  SESI_KHUSUS.forEach(pastikanSesiKhusus);
  // Sesi gabungan ('SEMUA') ikut terpakai oleh setiap kelas.
  const s = semuaSesi().find(
    (x) => (x.kelas === kelas || x.kelas === 'SEMUA') && x.status === 'berjalan',
  );
  if (!s) return null;
  const tq = semuaSesi().find((x) => x.kode === TERM_QUIZ.kode);
  return { ...s, termQuiz: tq ? { kode: tq.kode, status: tq.status } : null };
}

export function bukaSesi(kelas: KelasSesi, paket: string, durasiMenit: number): SesiInfo {
  const def = PAKET_BY_ID.get(paket);
  if (!def) throw new Error(`Paket ${paket} tidak dikenal`);
  // Sesi berjalan yang kelasnya beririsan ditutup; 'SEMUA' beririsan dengan semuanya.
  // TERM QUIZ hanya ditutup guru secara langsung, tidak ikut tertutup di sini.
  const daftar = semuaSesi().map((s) =>
    !KODE_KHUSUS.has(s.kode) &&
    (s.kelas === kelas || s.kelas === 'SEMUA' || kelas === 'SEMUA') && s.status === 'berjalan'
      ? { ...s, status: 'ditutup' as const }
      : s,
  );
  // Seed ikut memakai penghitung agar dua klik dalam milidetik yang sama tidak
  // menghasilkan kode kembar; lalu dipastikan belum pernah dipakai sesi mana pun.
  const terpakai = new Set(daftar.map((s) => s.kode));
  let kode = '';
  for (let putaran = 0; putaran < 50; putaran++) {
    const rand = mulberry32(hashSeed(kelas, paket, String(Date.now()), String(putaran)));
    kode = String(100000 + Math.floor(rand() * 900000));
    if (!terpakai.has(kode)) break;
  }
  // Kode keluar aplikasi Android — selalu berbeda dari kode sesi.
  let kodeKeluar = kode;
  for (let putaran = 0; putaran < 50 && kodeKeluar === kode; putaran++) {
    const rand = mulberry32(hashSeed('keluar', kelas, paket, String(Date.now()), String(putaran)));
    kodeKeluar = String(100000 + Math.floor(rand() * 900000));
  }
  const sesi: SesiInfo = {
    kode, kelas, paket, jenis: def.jenis, judul: def.judul, kodeKeluar,
    durasiMenit, dibukaPada: Date.now(), ditutupPada: null, status: 'berjalan',
  };
  daftar.unshift(sesi);
  simpanSesi(daftar);
  return sesi;
}

export function tutupSesi(kode: string): void {
  simpanSesi(
    semuaSesi().map((s) =>
      s.kode === kode ? { ...s, status: 'ditutup' as const, ditutupPada: Date.now() } : s,
    ),
  );
}

export function riwayatSesi(): SesiInfo[] {
  return semuaSesi();
}

/** Seluruh sesi yang sedang berjalan — dipakai penolong mode demo di layar masuk. */
export function sesiBerjalan(): SesiInfo[] {
  return semuaSesi().filter((s) => s.status === 'berjalan');
}

/**
 * Pesan untuk kode yang tidak dikenal. Dibedakan tegas dari "sudah ditutup":
 * salah ketik satu angka dan sesi yang benar-benar ditutup butuh tindakan yang
 * sangat berbeda dari murid.
 */
function pesanKodeTakDikenal(kode: string): string {
  const aktif = sesiBerjalan();
  if (aktif.length === 0) {
    return `Kode sesi ${kode} tidak dikenal, dan saat ini belum ada sesi yang dibuka di peramban ini. Guru perlu membuka sesi lebih dulu di Halaman Guru.`;
  }
  return `Kode sesi ${kode} tidak dikenal. Periksa kembali keenam angkanya — sesi yang sedang berjalan: ${aktif
    .map((s) => `${s.kode} (${s.kelas})`)
    .join(', ')}.`;
}

// ── Penyusunan soal ──────────────────────────────────────────────────────────

/** Buang kunci sebelum soal menyentuh UI — meniru batas server/klien PRD §10. */
function tanpaKunci(s: SoalBank): Soal {
  const { id, judul, unit, bobot, deskripsi, contoh, inputTersembunyi, kodeAwal } = s;
  return { id, judul, unit, bobot, deskripsi, contoh, inputTersembunyi, kodeAwal };
}

/**
 * Meniru susunKomposisi di Code.gs: sejumlah soal per tingkat dari seluruh soal
 * berjenis paket ini, diurutkan dengan nilai acak per NIS, tanpa soal kembar.
 */
function susunKomposisi(def: DefinisiPaket, nis: string, kodeSesi: string): SoalBank[] {
  const komposisi = def.komposisi!;
  const hasil: SoalBank[] = [];
  for (const tingkat of ['mudah', 'sedang', 'sulit'] as const) {
    const nilai = (s: SoalBank) => mulberry32(hashSeed(nis, kodeSesi, s.id))();
    const terpilih = [...BANK_BY_ID.values()]
      .filter((s) => s.jenis === def.jenis && s.tingkat === tingkat)
      .sort((a, b) => nilai(a) - nilai(b) || a.id.localeCompare(b.id))
      .slice(0, komposisi[tingkat])
      .sort((a, b) => a.unit.localeCompare(b.unit) || a.id.localeCompare(b.id));
    hasil.push(...terpilih);
  }
  return hasil;
}

function susunSoal(def: DefinisiPaket, nis: string, kodeSesi: string): SoalBank[] {
  if (def.komposisi) return susunKomposisi(def, nis, kodeSesi);
  const grup = grupSoal();
  return def.posisi.map((namaGrup, i) => {
    const kandidat = grup.get(namaGrup) ?? [];
    if (kandidat.length === 0) throw new Error(`Grup soal ${namaGrup} kosong`);
    // Seed dari NIS + sesi + posisi: konsisten saat refresh, berbeda antar murid.
    const rand = mulberry32(hashSeed(nis, kodeSesi, namaGrup, String(i)));
    return pilihAcak(kandidat, rand);
  });
}

export function ambilPaket(kodeSesi: string, nis: string): PaketUjian {
  tolakSebelumBuka(kodeSesi);
  const sesi = cariSesi(kodeSesi);
  if (!sesi) throw new Error(pesanKodeTakDikenal(kodeSesi));
  if (sesi.status !== 'berjalan') {
    throw new Error(`Sesi ${kodeSesi} sudah ditutup guru. Mintalah kode sesi yang baru.`);
  }
  // Meniru Code.gs: FE hanya sekali per NIS.
  if (sesi.paket === FE.paket && daftarKunci(K_KIRIM).some((k) => k.endsWith(`:${kodeSesi}:${nis}`))) {
    throw new Error(`NIS ${nis} sudah mengumpulkan ${sesi.judul}. FE hanya dapat dikerjakan sekali.`);
  }
  const def = PAKET_BY_ID.get(sesi.paket);
  if (!def) throw new Error('Paket ujian tidak dikenal');
  return {
    paket: def.paket,
    judul: def.judul,
    subjudul: def.subjudul,
    jenis: def.jenis,
    durasiMenit: sesi.durasiMenit,
    soal: susunSoal(def, nis, kodeSesi).map(tanpaKunci),
  };
}

// ── Penilaian ────────────────────────────────────────────────────────────────

export function nilaiSubmisi(p: SubmitPayload): HasilPenilaian {
  // Sama dengan toleransiKirimMenit di Code.gs: Pre-FE 120 menit, sesi berjam tutup lain 15 menit.
  tolakSebelumBuka(p.sesi, p.sesi === PRE_FE.kode ? 120 : 15);
  const perSoal: HasilPenilaian['perSoal'] = [];
  let lulusTotal = 0;
  let testTotal = 0;
  let bobotTotal = 0;
  let nilaiBerbobot = 0;
  // Meniru Code.gs: pembahasan Pre-FE hanya bila minimal sekian soal dikerjakan.
  const dikerjakan = p.jawaban.filter((j) => {
    const isi = (j.kode ?? '').trim();
    return isi !== '' && isi !== (BANK_BY_ID.get(j.soalId)?.kodeAwal ?? '').trim();
  }).length;
  const bukaPembahasan = p.paket === PRE_FE.paket && dikerjakan >= PRE_FE_MINIMAL_PEMBAHASAN;

  for (const jawaban of p.jawaban) {
    const soal = BANK_BY_ID.get(jawaban.soalId);
    if (!soal) continue;
    const kunci = soal.outputKunci;
    let lulus = 0;
    // Waktu habis saat masih diblokir: progres dianggap hangus, nilai dipaksa 0 —
    // termasuk soal yang kuncinya kebetulan keluaran kosong.
    if (p.status !== 'diblokir') {
      kunci.forEach((benar, i) => {
        const keluaran = jawaban.output[i] ?? '';
        if (normalisasiKeluaran(keluaran) === normalisasiKeluaran(benar)) lulus++;
      });
    }
    const total = kunci.length;
    const nilai = total === 0 ? 0 : Math.round((lulus / total) * 100);
    perSoal.push({
      soalId: soal.id, judul: soal.judul, lulus, total, nilai,
      ...(bukaPembahasan && soal.pembahasan ? { pembahasan: soal.pembahasan } : {}),
    });
    lulusTotal += lulus;
    testTotal += total;
    bobotTotal += soal.bobot;
    nilaiBerbobot += nilai * soal.bobot;
  }

  const nilai = bobotTotal === 0 ? 0 : Math.round(nilaiBerbobot / bobotTotal);
  const rand = mulberry32(hashSeed(p.nis, p.sesi, p.paket));
  const konfirmasi = kodeKonfirmasi(rand);

  // Unit dengan soal di bawah 60 dianggap perlu diulang.
  const perluDiulang = [
    ...new Set(
      perSoal
        .filter((s) => s.nilai < 60)
        .map((s) => BANK_BY_ID.get(s.soalId)?.unit)
        .filter((u): u is string => Boolean(u)),
    ),
  ];

  const hasil: HasilPenilaian = {
    ok: true, nilai, testLulus: lulusTotal, testTotal, perSoal, konfirmasi, perluDiulang,
    pembahasanTerkunci: p.paket === PRE_FE.paket && !bukaPembahasan
      ? { dikerjakan, minimal: PRE_FE_MINIMAL_PEMBAHASAN } : null,
  };

  // Baris duplikat (NIS + paket + sesi sama) menimpa, tidak menambah (PRD §11).
  const kunciBaris = `${K_KIRIM}${p.kelas}:${p.jenis}:${p.sesi}:${p.nis}`;
  const baris: BarisTersimpan = {
    ...p, ts: Date.now(), nilai, testLulus: lulusTotal, testTotal, konfirmasi, perSoal,
  };
  tulis(kunciBaris, baris);
  return hasil;
}

// ── Papan pantau ─────────────────────────────────────────────────────────────

const K_PANTAU = 'demo:pantau:';

/** Simpanan denyut mode demo — di server ini adalah sheet `_Progres`. */
interface BarisPantauTersimpan extends BarisPantau {
  sesi: string;
  /** Nomor urut "buka blokir" dari guru; murid membandingkannya dengan miliknya. */
  bukaBlokirKe: number;
}

export function denyut(d: Denyut): { tambahanMenit: number; bukaBlokirKe: number } {
  const kunci = `${K_PANTAU}${d.sesi}:${d.nis}`;
  const lama = baca<BarisPantauTersimpan | null>(kunci, null);
  const tambahanMenit = lama?.tambahanMenit ?? 0;
  const bukaBlokirKe = lama?.bukaBlokirKe ?? 0;
  tulis(kunci, {
    sesi: d.sesi,
    kelas: d.kelas,
    nis: d.nis,
    nama: d.nama,
    soalAktif: d.soalAktif,
    totalSoal: d.totalSoal,
    diisi: d.diisi,
    lulusContoh: d.lulusContoh,
    jalanSoalAktif: d.jalanSoalAktif,
    detikSoalAktif: d.detikSoalAktif,
    pindahTab: d.pindahTab,
    sisaDetik: d.sisaDetik,
    status: d.status,
    diblokirSampai: d.diblokirSampai,
    keluarLayarPenuh: d.keluarLayarPenuh ?? 0,
    // Tambahan menit dan buka blokir milik guru — denyut tidak boleh menimpanya.
    tambahanMenit,
    bukaBlokirKe,
    diperbaruiPada: Date.now(),
  } satisfies BarisPantauTersimpan);
  return { tambahanMenit, bukaBlokirKe };
}

/** Meniru sheet _Kecurangan: satu baris per kejadian. */
export function catatKecurangan(k: KirimanKecurangan): void {
  const daftar = baca<unknown[]>('demo:kecurangan', []);
  for (const kej of k.kejadian) {
    daftar.push({ ...kej, diterima: Date.now(), sesi: k.sesi, kelas: k.kelas, nis: k.nis, nama: k.nama, perangkat: k.perangkat });
  }
  tulis('demo:kecurangan', daftar);
}

/** Guru mengakhiri blokir seorang murid lebih awal. */
export function bukaBlokir(sesi: string, nis: string): boolean {
  const kunci = `${K_PANTAU}${sesi}:${nis}`;
  const b = baca<BarisPantauTersimpan | null>(kunci, null);
  if (!b) return false;
  tulis(kunci, { ...b, bukaBlokirKe: (b.bukaBlokirKe ?? 0) + 1 });
  return true;
}

export function pantau(sesi: string): BarisPantau[] {
  return daftarKunci(`${K_PANTAU}${sesi}:`)
    .map((k) => baca<BarisPantauTersimpan | null>(k, null))
    .filter((b): b is BarisPantauTersimpan => b !== null)
    .sort((a, b) => a.nama.localeCompare(b.nama, 'id'));
}

export function tambahWaktu(sesi: string, nis: string, menit: number): number {
  const kunci = daftarKunci(`${K_PANTAU}${sesi}:`).filter(
    (k) => nis === 'SEMUA' || k.endsWith(`:${nis}`),
  );
  for (const k of kunci) {
    const b = baca<BarisPantauTersimpan | null>(k, null);
    if (b) tulis(k, { ...b, tambahanMenit: (b.tambahanMenit ?? 0) + menit });
  }
  return kunci.length;
}

// ── Rekap ────────────────────────────────────────────────────────────────────

export function rekap(kelas: Kelas, jenis: string, kodeSesi: string): BarisRekap[] {
  const awalan = `${K_KIRIM}${kelas}:${jenis}:${kodeSesi}:`;
  return daftarKunci(awalan)
    .map((k) => baca<BarisTersimpan | null>(k, null))
    .filter((b): b is BarisTersimpan => b !== null)
    .sort((a, b) => a.nama.localeCompare(b.nama, 'id'))
    .map((b) => ({
      nama: b.nama,
      nis: b.nis,
      nilai: b.nilai,
      testLulus: `${b.testLulus}/${b.testTotal}`,
      durasiMenit: b.durasiMenit,
      pindahTab: b.pindahTab,
      status: b.status,
      konfirmasi: b.konfirmasi,
    }));
}

// ── Pemeriksa bank soal (F-G05 / mitigasi §15) ───────────────────────────────

export interface PeriksaItem {
  id: string;
  judul: string;
  jumlahContoh: number;
  jumlahTersembunyi: number;
  /** Diisi pemeriksa setelah menjalankan kodeReferensi. */
  masalah: string[];
}

/** Pemeriksaan struktural — tanpa menjalankan Python. */
export function periksaStruktur(): PeriksaItem[] {
  const out: PeriksaItem[] = [];
  for (const s of BANK_BY_ID.values()) {
    const masalah: string[] = [];
    if (s.inputTersembunyi.length !== s.outputKunci.length) {
      masalah.push(
        `jumlah input tersembunyi (${s.inputTersembunyi.length}) tidak sama dengan jumlah kunci (${s.outputKunci.length})`,
      );
    }
    if (s.contoh.length < 1) masalah.push('tidak punya test contoh');
    if (!s.deskripsi.trim()) masalah.push('deskripsi kosong');
    if (!s.kodeReferensi.trim()) masalah.push('kodeReferensi kosong');
    out.push({
      id: s.id, judul: s.judul,
      jumlahContoh: s.contoh.length,
      jumlahTersembunyi: s.inputTersembunyi.length,
      masalah,
    });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** Seluruh test (contoh + tersembunyi) beserta kunci — untuk pemeriksa. */
export function semuaTestUntukPeriksa(): {
  id: string; judul: string; kodeReferensi: string; kasus: { input: string; harap: string }[];
}[] {
  return [...BANK_BY_ID.values()].map((s) => ({
    id: s.id,
    judul: s.judul,
    kodeReferensi: s.kodeReferensi,
    kasus: [
      ...s.contoh.map((k) => ({ input: k.input, harap: k.output })),
      ...s.inputTersembunyi.map((inp, i) => ({ input: inp, harap: s.outputKunci[i] ?? '' })),
    ],
  }));
}
