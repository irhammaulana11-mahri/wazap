# Daftar Temuan Audit WAZAP

Diisi oleh agent auditor (Codex) mengikuti `CODEX_AUDIT_BRIEF.md`. Diperbaiki oleh agent lain; ubah **Status** dan isi **Catatan penyelesaian** setelah selesai.

- Status sah: `OPEN` | `IN_PROGRESS` | `FIXED` | `WONTFIX` | `FALSE_POSITIVE`
- Severity: `CRITICAL` | `HIGH` | `MEDIUM` | `LOW` | `INFO`
- Kepercayaan: `CONFIRMED` | `PLAUSIBLE`

## Ringkasan

| Severity | OPEN | IN_PROGRESS | FIXED | WONTFIX / FALSE_POSITIVE |
|---|---|---|---|---|
| CRITICAL | 0 | 0 | 0 | 0 |
| HIGH | 0 | 0 | 0 | 0 |
| MEDIUM | 0 | 0 | 0 | 0 |
| LOW | 0 | 0 | 0 | 0 |
| INFO | 0 | 0 | 0 | 0 |

## Indeks

| ID | Severity | Area | Judul | Status |
|---|---|---|---|---|
| (belum ada temuan) | | | | |

## Templat temuan (salin untuk tiap temuan baru, tambahkan di bawah garis)

```markdown
### AUD-000 — Judul singkat dan spesifik

- **Severity:** HIGH
- **Kepercayaan:** CONFIRMED
- **Area:** A Keamanan | B Backend | C Database | D Frontend | E Deploy | F Dokumen | G Tes
- **Status:** OPEN
- **Lokasi:** `backend/src/modules/x/y.ts:123` (tambahkan semua lokasi terkait)
- **Deskripsi:** Apa yang salah dan mengapa itu masalah.
- **Bukti / reproduksi:** Kutipan kode singkat, keluaran perintah, atau langkah yang dapat diulang.
- **Dampak:** Skenario konkret (input/keadaan -> hasil salah).
- **Perbaikan yang disarankan:** Langkah konkret (file, fungsi, pendekatan).
- **Cara verifikasi:** Tes yang harus ditambah/dijalankan dan hasil yang diharapkan.
- **Terkait:** ADR / migrasi / temuan lain (bila ada).
- **Catatan penyelesaian:** (diisi agent perbaikan: commit, tes yang dijalankan, tanggal)
```

---

## Temuan

(Belum ada. Auditor menambahkan temuan di bawah ini.)
