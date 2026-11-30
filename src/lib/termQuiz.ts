/**
 * Penilaian yang dibuka dari menu beranda tanpa kode sesi (TERM QUIZ, Pre-FE,
 * FE). Murid cukup mengisi nama, kelas, dan NIS.
 *
 * Nilai-nilai ini HARUS sama dengan SESI_KHUSUS di apps-script/Code.gs.
 *
 * Jam buka/tutup di sini hanya untuk tampilan (menu terkunci dan hitung mundur).
 * Yang menentukan adalah server: Apps Script menolak memberi soal di luar jadwal
 * menurut jam Google, jadi mengubah jam HP tidak membuka soal lebih awal.
 */
export interface SesiKhusus {
  kode: string;
  paket: string;
  judul: string;
  /** Dua huruf di lingkaran kartu beranda. */
  singkat: string;
  durasiMenit: number;
  jumlahSoal: number;
  /** Rincian soal, mis. "2 soal Unit 1 · 2 Unit 2 · 3 Unit 3 · 3 Unit 4". */
  rincian: string;
  /** Satu kalimat pengantar di halaman masuk. */
  pengantar: string;
  bukaPada: number;
  labelBuka: string;
  tutupPada?: number;
  labelTutup?: string;
  rute: string;
}

export const TERM_QUIZ = {
  kode: 'TQ1-2627',
  paket: 'term-1-2627',
  judul: 'TERM QUIZ 1 2026/2027',
  singkat: 'TQ',
  durasiMenit: 75,
  jumlahSoal: 15,
  komposisi: { mudah: 7, sedang: 5, sulit: 3 },
  rincian: '7 mudah · 5 sedang · 3 sulit, diacak per murid',
  pengantar: 'Soal berbahasa Inggris dari Unit 1–3. Setiap murid mendapat susunan soal yang berbeda.',
  bukaPada: Date.parse('2026-09-29T11:14:00+07:00'),
  labelBuka: 'Selasa, 29 September 2026 pukul 11.14 WIB',
  rute: '/term-quiz',
} as const;

export const PRE_FE: SesiKhusus = {
  kode: 'PREFE-2627',
  paket: 'pre-fe',
  judul: 'PRE-FE 2026/2027',
  singkat: 'PF',
  durasiMenit: 120,
  jumlahSoal: 10,
  rincian: '2 soal Unit 1 · 2 Unit 2 · 3 Unit 3 · 3 Unit 4, mudah–sedang',
  pengantar: 'Latihan sebelum FE dari Unit 1–4. Setelah mengirim, pembahasan langkah demi langkah terbuka bila kamu mengerjakan minimal 5 soal.',
  bukaPada: Date.parse('2026-11-29T00:00:00+07:00'),
  labelBuka: 'Minggu, 29 November 2026',
  tutupPada: Date.parse('2026-11-30T21:00:00+07:00'),
  labelTutup: '21.00 WIB, Senin 30 November 2026',
  rute: '/pre-fe',
};

export const FE: SesiKhusus = {
  kode: 'FE-2627',
  paket: 'fe',
  judul: 'FE 2026/2027',
  singkat: 'FE',
  durasiMenit: 120,
  jumlahSoal: 10,
  rincian: '2 soal Unit 1 · 2 Unit 2 · 3 Unit 3 · 3 Unit 4, mudah–sedang',
  pengantar: 'Ujian Unit 1–4. Dua soal ditulis dalam bahasa Inggris. Waktu pengerjaan berakhir pukul 12.00 WIB.',
  bukaPada: Date.parse('2026-12-01T10:00:00+07:00'),
  labelBuka: 'Selasa, 1 Desember 2026 pukul 10.00 WIB',
  tutupPada: Date.parse('2026-12-01T12:00:00+07:00'),
  labelTutup: '12.00 WIB',
  rute: '/fe',
};

/** Ditampilkan di beranda. TERM QUIZ 1 sudah ditutup guru, jadi tidak lagi ditampilkan. */
export const MENU_KHUSUS: SesiKhusus[] = [PRE_FE, FE];

export const KODE_KHUSUS = new Set<string>([TERM_QUIZ, PRE_FE, FE].map((s) => s.kode));

export function sudahBuka(s: SesiKhusus, sekarang = Date.now()): boolean {
  return sekarang >= s.bukaPada;
}

export function sudahTutup(s: SesiKhusus, sekarang = Date.now()): boolean {
  return s.tutupPada !== undefined && sekarang >= s.tutupPada;
}

/** "3 jam 12 menit" / "4 menit 05 detik" — hitung mundur menuju jam buka. */
export function sisaMenujuBuka(s: SesiKhusus, sekarang = Date.now()): string {
  const detik = Math.max(0, Math.ceil((s.bukaPada - sekarang) / 1000));
  const hari = Math.floor(detik / 86400);
  const jam = Math.floor((detik % 86400) / 3600);
  const menit = Math.floor((detik % 3600) / 60);
  if (hari > 0) return `${hari} hari ${jam} jam`;
  if (jam > 0) return `${jam} jam ${menit} menit`;
  return `${menit} menit ${String(detik % 60).padStart(2, '0')} detik`;
}
