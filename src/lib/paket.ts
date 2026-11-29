import { TERM_QUIZ } from './termQuiz';
import type { JenisPenilaian } from './types';

/**
 * Susunan paket penilaian. Setiap entri `posisi` menyebut *grup* soal, bukan
 * soal tertentu — soal sebenarnya dipilih acak dari grup itu dengan seed NIS
 * (F-U04), sehingga dua murid bisa mendapat varian berbeda tetapi setara.
 */
export interface DefinisiPaket {
  paket: string;
  judul: string;
  subjudul: string;
  jenis: JenisPenilaian;
  durasiMenit: number;
  posisi: string[];
  /**
   * Paket khusus tidak dibuka guru lewat formulir sesi, melainkan dari menu
   * beranda dengan kode sesi tetap. Karena itu tidak muncul di pilihan paket.
   */
  khusus?: boolean;
  /** Soal diambil per tingkat dari seluruh soal berjenis ini; `posisi` diabaikan. */
  komposisi?: { mudah: number; sedang: number; sulit: number };
}

export const PAKET: DefinisiPaket[] = [
  {
    paket: 'uts-ganjil',
    judul: 'Ujian Tengah Semester',
    subjudul: 'Unit 1–3 · Variabel, Operator, Percabangan',
    jenis: 'ujian',
    durasiMenit: 90,
    // Gradasi mudah → sulit (PRD §17).
    posisi: ['u1-p1', 'u1-p4', 'u2-p1', 'u2-p2', 'u1-p2', 'u2-p5', 'u3-p1', 'u3-p5', 'u3-p2', 'u3-p3'],
  },
  {
    paket: 'uas-genap',
    judul: 'Ujian Akhir Semester',
    subjudul: 'Unit 1–7 · seluruh materi semester',
    jenis: 'ujian',
    durasiMenit: 90,
    posisi: ['u1-p3', 'u2-p3', 'u3-p2', 'u4-p2', 'u4-p5', 'u5-p1', 'u6-p1', 'u6-p3', 'u7-p2', 'u7-p4'],
  },
  {
    paket: 'pra-term',
    judul: 'Pra-Term Quiz',
    subjudul: 'Unit 1–3 · 20 soal berbahasa Inggris',
    jenis: 'termquiz',
    durasiMenit: 70,
    // U1 (tq-p1..6) → U2 (tq-p7..13) → U3 (tq-p14..20), mudah → sulit di tiap unit.
    posisi: Array.from({ length: 20 }, (_, i) => `tq-p${i + 1}`),
  },
  {
    paket: 'term-1',
    judul: 'Term Quiz 1',
    subjudul: 'Unit 1–3 · 15 soal berbahasa Inggris',
    jenis: 'termquiz',
    durasiMenit: 55,
    // U1 (tq2-p1..5) → U2 (tq2-p6..10) → U3 (tq2-p11..15), mudah → sulit di tiap unit.
    posisi: Array.from({ length: 15 }, (_, i) => `tq2-p${i + 1}`),
  },
  {
    paket: 'remedial-tq',
    judul: 'Remedial TQ',
    subjudul: 'Unit 1–3 · 8 soal berbahasa Inggris (4 mudah, 3 sedang, 1 sulit)',
    jenis: 'termquiz',
    durasiMenit: 40,
    // Soal remedial berjenis 'remedial' di bank, jadi tidak ikut komposisi acak TERM QUIZ.
    posisi: Array.from({ length: 8 }, (_, i) => `rm-p${i + 1}`),
  },
  {
    paket: TERM_QUIZ.paket,
    judul: TERM_QUIZ.judul,
    subjudul: '15 soal acak dari seluruh soal term quiz · 7 mudah, 5 sedang, 3 sulit',
    jenis: 'termquiz',
    durasiMenit: TERM_QUIZ.durasiMenit,
    posisi: [],
    khusus: true,
    komposisi: { ...TERM_QUIZ.komposisi },
  },
  { paket: 'kuis-u1', judul: 'Kuis Unit 1', subjudul: 'Variabel & Tipe Data', jenis: 'kuis', durasiMenit: 20,
    posisi: ['u1-p1', 'u1-p2', 'u1-p3', 'u1-p4', 'u1-p5'] },
  { paket: 'kuis-u2', judul: 'Kuis Unit 2', subjudul: 'Operator & I/O', jenis: 'kuis', durasiMenit: 20,
    posisi: ['u2-p1', 'u2-p2', 'u2-p3', 'u2-p4', 'u2-p5'] },
  { paket: 'kuis-u3', judul: 'Kuis Unit 3', subjudul: 'Percabangan', jenis: 'kuis', durasiMenit: 20,
    posisi: ['u3-p1', 'u3-p2', 'u3-p3', 'u3-p4', 'u3-p5'] },
  { paket: 'kuis-u4', judul: 'Kuis Unit 4', subjudul: 'Perulangan', jenis: 'kuis', durasiMenit: 20,
    posisi: ['u4-p1', 'u4-p2', 'u4-p3', 'u4-p4', 'u4-p5'] },
  // Pre-FE dan FE dibuka murid dari menu beranda; di sini hanya untuk uji coba guru.
  { paket: 'pre-fe', judul: 'PRE-FE 2026/2027', subjudul: 'Unit 1–4 · 10 soal mudah–sedang, dengan pembahasan', jenis: 'ujian',
    durasiMenit: 120, posisi: Array.from({ length: 10 }, (_, i) => `pf-p${String(i + 1).padStart(2, '0')}`), khusus: true },
  { paket: 'fe', judul: 'FE 2026/2027', subjudul: 'Unit 1–4 · 10 soal mudah–sedang, 2 berbahasa Inggris', jenis: 'ujian',
    durasiMenit: 120, posisi: Array.from({ length: 10 }, (_, i) => `fe-p${String(i + 1).padStart(2, '0')}`), khusus: true },
  { paket: 'uji-u4', judul: 'Uji Materi Unit 4', subjudul: 'Perulangan · 7 soal (4 mudah, 2 sedang, 1 sulit)', jenis: 'kuis',
    durasiMenit: 30, posisi: Array.from({ length: 7 }, (_, i) => `u4u-p${i + 1}`) },
  { paket: 'kuis-u5', judul: 'Kuis Unit 5', subjudul: 'Koleksi Data', jenis: 'kuis', durasiMenit: 20,
    posisi: ['u5-p1', 'u5-p2', 'u5-p3', 'u5-p4', 'u5-p5'] },
  { paket: 'kuis-u6', judul: 'Kuis Unit 6', subjudul: 'String', jenis: 'kuis', durasiMenit: 20,
    posisi: ['u6-p1', 'u6-p2', 'u6-p3', 'u6-p4', 'u6-p5'] },
  { paket: 'kuis-u7', judul: 'Kuis Unit 7', subjudul: 'Fungsi', jenis: 'kuis', durasiMenit: 20,
    posisi: ['u7-p1', 'u7-p2', 'u7-p3', 'u7-p4', 'u7-p5'] },
];

export const PAKET_BY_ID = new Map(PAKET.map((p) => [p.paket, p]));

/** Nama sheet nilai per jenis penilaian, mis. "XA — Term Quiz" (sama dengan Code.gs). */
export const NAMA_SHEET_JENIS: Record<JenisPenilaian, string> = {
  ujian: 'Ujian',
  kuis: 'Kuis',
  termquiz: 'Term Quiz',
};
