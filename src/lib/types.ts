/** Bentuk data yang dipertukarkan dengan Apps Script (PRD §12). */

export type Kelas = 'XA' | 'XB' | 'XC' | 'XD';
export const KELAS_LIST: Kelas[] = ['XA', 'XB', 'XC', 'XD'];

/**
 * Kelas yang dilayani satu sesi. `SEMUA` dipakai saat beberapa kelas ujian
 * bersamaan: satu kode sesi dan satu kode keluar untuk semuanya. Murid tetap
 * memilih kelasnya sendiri saat masuk, dan nilainya masuk ke sheet kelas itu.
 */
export type KelasSesi = Kelas | 'SEMUA';
export const KELAS_SEMUA = 'SEMUA';

/** `ujian` = UTS/UAS (10 soal / 90 menit). `kuis` = kuis unit (5 soal / 20 menit). */
// `termquiz` = Pra-Term Quiz (20 soal / 70 menit, U1–U3, berbahasa Inggris).
// Jenis menentukan sheet nilainya: "XA — Ujian", "XA — Kuis", "XA — Term Quiz".
export type JenisPenilaian = 'ujian' | 'kuis' | 'termquiz';

export interface TestContoh {
  input: string;
  output: string;
}

/**
 * Soal seperti yang diterima browser. Perhatikan: `outputKunci` TIDAK ADA —
 * server hanya mengirim input test tersembunyi (PRD §10, F-U06).
 */
export interface Soal {
  id: string;
  judul: string;
  unit: string;
  bobot: number;
  deskripsi: string;
  contoh: TestContoh[];
  inputTersembunyi: string[];
  kodeAwal?: string;
}

export interface PaketUjian {
  paket: string;
  judul: string;
  subjudul: string;
  jenis: JenisPenilaian;
  durasiMenit: number;
  soal: Soal[];
}

export interface Identitas {
  nama: string;
  nis: string;
  kelas: Kelas;
  sesi: string;
}

export interface JawabanTerkirim {
  soalId: string;
  /** Keluaran mentah dari menjalankan kode murid atas tiap input tersembunyi. */
  output: string[];
  kode: string;
}

export interface SubmitPayload extends Identitas {
  paket: string;
  jenis: JenisPenilaian;
  jawaban: JawabanTerkirim[];
  durasiMenit: number;
  pindahTab: number;
  /** `diblokir` = waktu habis saat murid masih diblokir anti-cheat; nilainya dipaksa 0. */
  status: 'selesai' | 'waktu-habis' | 'diblokir';
}

export interface HasilPenilaian {
  ok: true;
  nilai: number;
  testLulus: number;
  testTotal: number;
  /** `pembahasan` hanya ada untuk Pre-FE: langkah-langkah, satu per baris. */
  perSoal: { soalId: string; judul: string; lulus: number; total: number; nilai: number; pembahasan?: string }[];
  konfirmasi: string;
  /** Unit yang perlu diulang, dihitung server dari soal yang lemah. */
  perluDiulang?: string[];
  /** Pre-FE: pembahasan tertahan karena soal yang dikerjakan kurang dari minimal. */
  pembahasanTerkunci?: { dikerjakan: number; minimal: number } | null;
}

export interface GagalResponse {
  ok: false;
  pesan: string;
}

export interface BarisRekap {
  nama: string;
  nis: string;
  nilai: number | null;
  testLulus: string;
  durasiMenit: number | null;
  pindahTab: number;
  status: string;
  konfirmasi: string;
  /** Diisi bila murid masih mengerjakan. */
  progres?: string;
}

export interface SesiInfo {
  kode: string;
  /** Kelas yang dilayani; 'SEMUA' berarti satu sesi untuk beberapa kelas sekaligus. */
  kelas: KelasSesi;
  paket: string;
  jenis: JenisPenilaian;
  judul: string;
  durasiMenit: number;
  dibukaPada: number;
  ditutupPada: number | null;
  status: 'berjalan' | 'ditutup';
  /**
   * Kode yang dipakai guru untuk melepas kunci aplikasi Android sebelum murid
   * selesai. Hanya ikut pada jawaban aksi ber-PIN, jadi tidak pernah sampai ke
   * perangkat murid. Kosong untuk sesi lama yang dibuka sebelum fitur ini ada.
   */
  kodeKeluar?: string;
  /**
   * Keadaan TERM QUIZ, hanya pada jawaban halaman guru. Kartu sesi menampilkan
   * satu sesi saja, jadi ini dipakai untuk memberi tahu guru bahwa TERM QUIZ
   * tetap berjalan ketika sesi lain sedang ditampilkan.
   */
  termQuiz?: { kode: string; status: 'berjalan' | 'ditutup' } | null;
}

/**
 * Satu baris sheet `_Bank` (PRD §17). Tipe ini dipakai bersama oleh bank demo
 * dan stub produksinya, karena itu tinggal di sini dan bukan di bankDemo.ts.
 */
export interface SoalBank extends Soal {
  /** Soal dalam grup yang sama saling menggantikan saat pengacakan (F-U04). */
  grup: string;
  tingkat: 'mudah' | 'sedang' | 'sulit';
  /** `remedial` = soal Remedial TQ; sengaja di luar kumpulan acak TERM QUIZ. */
  jenis: JenisPenilaian | 'keduanya' | 'remedial';
  /** Tidak pernah dikirim ke browser pada arsitektur sungguhan. */
  outputKunci: string[];
  /** Solusi guru — dipakai "Periksa Bank Soal" untuk memvalidasi kunci. */
  kodeReferensi: string;
  /** Langkah pembahasan Pre-FE, satu per baris; dikirim hanya setelah jawaban dinilai. */
  pembahasan?: string;
}

/** Kabar berkala dari murid yang sedang mengerjakan (papan pantau guru). */
export interface Denyut {
  sesi: string;
  kelas: Kelas;
  nis: string;
  nama: string;
  /** Nomor soal yang sedang dibuka, 1-based. */
  soalAktif: number;
  totalSoal: number;
  diisi: number;
  lulusContoh: number;
  jalanSoalAktif: number;
  detikSoalAktif: number;
  pindahTab: number;
  sisaDetik: number;
  status: 'mengerjakan' | 'mengirim' | 'diblokir';
  /** Epoch ms blokir anti-cheat berakhir; null bila tidak diblokir. */
  diblokirSampai: number | null;
  /** Berapa kali murid keluar dari layar penuh. */
  keluarLayarPenuh: number;
}

/** Satu kejadian mencurigakan selama ujian; dicatat di sheet `_Kecurangan`. */
export interface KejadianKecurangan {
  /** Epoch ms menurut perangkat murid. */
  ts: number;
  jenis: string;
  /** Hitungan ke berapa untuk jenis ini; 0 bila tidak relevan. */
  ke: number;
  keterangan: string;
}

export interface KirimanKecurangan {
  sesi: string;
  kelas: string;
  nis: string;
  nama: string;
  perangkat: string;
  kejadian: KejadianKecurangan[];
}

export interface BarisPantau {
  /** Kelas murid; penting pada sesi gabungan yang memuat beberapa kelas. */
  kelas: string;
  nis: string;
  nama: string;
  soalAktif: number;
  totalSoal: number;
  diisi: number;
  lulusContoh: number;
  jalanSoalAktif: number;
  detikSoalAktif: number;
  pindahTab: number;
  sisaDetik: number;
  status: string;
  tambahanMenit: number;
  diblokirSampai: number | null;
  keluarLayarPenuh: number;
  diperbaruiPada: number | null;
}
