# Rancangan: salinan harian pustaka media ke disk sistem

Tanggal: 2026-12-07. Status: disetujui dan diimplementasikan 2026-12-07.

## Tujuan
Berkas pustaka media dapat dipulihkan bila drive data (`/srv/data`) rusak. Saat ini media dan cadangan database
berada di drive yang sama, dan cadangan harian tidak memuat media.

**Bukan tujuan:** melindungi dari kehilangan seluruh server, enkripsi salinan, tampilan di konsol, mengubah
cadangan database atau skrip flashdisk.

## Pendekatan
| Pendekatan | Untung rugi |
|---|---|
| **Salinan cermin `rsync`, berkas terhapus disimpan 14 hari (dipilih)** | hanya menyalin berkas baru; penghapusan tetap berlaku setelah 14 hari |
| Arsip `tar` harian, simpan 14 | sederhana, tetapi ruang 14 kali ukuran media |
| Salinan yang hanya menambah | berkas yang dihapus pelanggan tersimpan selamanya |

Tujuan salinan: disk sistem (pilihan pemilik; 2026-12-07 kosong 405 GB, media 252 KB).

## Cara kerja
-   `backup-run.sh` (cron 02.17 yang sudah ada) menjalankan salinan media setelah cadangan database berhasil.
-   Aktif hanya bila `MEDIA_BACKUP_DIR` diisi di `backup.env`; kosong = perilaku sekarang.
    Sumber: `MEDIA_BACKUP_SOURCE` (`/srv/data/wazap/media`). Tujuan: `/var/backups/wazap-media` (0700).
-   Isi tujuan: `current/` (cermin) dan `deleted/<tanggal>/` (berkas yang sudah hilang dari sumber).
    Folder `deleted/` yang lebih tua dari `RETENTION_DAYS` (14) dihapus. Berkas sementara `*.tmp-*` dilewati.

## Pagar
Gagal dengan pesan Telegram (jalur alarm cadangan yang sudah ada), tanpa menghapus apa pun, bila:
-   sumber tidak ada atau tidak dapat dibaca;
-   sumber kosong padahal salinan berisi (tanda drive atau folder bermasalah; bila pelanggan memang menghapus
    semua berkas, operator mengosongkan `current/` secara manual);
-   tujuan satu perangkat dengan sumber, atau ruang bebas tidak cukup;
-   `rsync` gagal.

Kegagalan salinan media tidak membatalkan cadangan database yang sudah jadi, tetapi hasil keseluruhan = gagal.

## Pemulihan
Salin `current/` kembali ke folder media, pemilik pengguna aplikasi, izin 0700/0600. Bila database dipulihkan ke
cadangan yang lebih lama, ambil juga berkas yang diperlukan dari `deleted/`.

## Dampak privasi
Berkas yang dihapus pelanggan masih ada di salinan hingga 14 hari. Halaman `/privacy` sekarang hanya menyebut
cadangan basis data 14 hari, jadi perlu menyebut berkas media juga. Perubahan itu lewat prompt untuk agen
frontend, sebelum salinan diaktifkan di produksi.

## Selesai bila
-   Tes perilaku: salin awal, berkas terhapus pindah ke `deleted/`, retensi, setiap pagar, dan fitur mati bila
    tidak dikonfigurasi.
-   RUNBOOK dan BACKUP_RESTORE memuat pemasangan dan pemulihan; ADR-066; CHANGELOG; PRODUCTION_READINESS diperbarui.
-   Di server: pemilik menjalankan pemasangan satu kali, satu cadangan manual, dan membandingkan jumlah berkas.

## Diserahkan ke pelaksana
Nama fungsi, struktur tes, dan apakah pemasangan berupa skrip kecil atau perintah di RUNBOOK.
