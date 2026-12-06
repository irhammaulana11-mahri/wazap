# Salinan harian pustaka media --- Rencana

**Goal:** berkas media dapat dipulihkan bila drive data rusak.
**Spec:** `docs/superpowers/specs/2026-12-07-cadangan-media-design.md`
**Eksekusi:** dikerjakan langsung di sesi ini (disetujui pemilik 2026-12-07).

## Task 1: `deploy/production/bin/backup-media.sh`
Env: `MEDIA_BACKUP_DIR`, `MEDIA_BACKUP_SOURCE`, `RETENTION_DAYS` (14), `BACKUP_MIN_FREE_MB` (500). Keluar 0 berhasil; 1 gagal,
baris terakhir = alasan. Tes `backend/test/backup-media.test.ts`: salin awal, berkas terhapus ke `deleted/`, retensi, pagar.

## Task 2: dipanggil `backup-run.sh`
Setelah cadangan database, hanya bila `MEDIA_BACKUP_DIR` diisi; gagal = alarm dan keluar 1. Tes di berkas yang sama.

## Task 3: frontend
`/privacy` menyebut berkas media di cadangan (tes di `frontend-privacy.test.ts`); label "Kewenangan Admin" di Pengaturan.

## Task 4: dokumen dan CI
RUNBOOK P28, BACKUP_RESTORE, ADR-066, PRODUCTION_READINESS, CHANGELOG; `rsync` di CI.

## Review Focus
Sumber lepas/kosong tidak boleh menghapus salinan; subfolder tak terbaca; nama folder asing di `deleted/` tidak dihapus.
