# Kesiapan produksi (dinilai ulang 2026-12-07)

**Putusan: produksi sudah berjalan di `wazap.bolinggo.org` (dashboard) dan `api-wazap.bolinggo.org` (API) lewat Cloudflare Tunnel, layak untuk PILOT TERBATAS (tenant yang dikenal, beban kecil). BELUM siap untuk beban besar atau tenant anonim, dan belum semua gerbang terpenuhi.**
Paket penyiapan: `deploy/production/README.md` (ADR-050). Status server di bawah berasal dari catatan pemasangan sampai 2026-12-07 (rilis chat grup dan pemasangan salinan media dijalankan pemilik; `verify.sh` lulus).

## Yang sudah terbukti
| Area | Bukti |
|---|---|
| Fungsi dan isolasi | suite penuh mode kontrak 536 lulus, 0 dilewati (2026-12-02, sebelum penambahan sesudahnya); RLS ENABLE+FORCE; uji lintas tenant |
| Daya tahan | uji lama 6 jam di staging: sesi CONNECTED terus, tanpa restart, memori tidak naik (`MONITORING_ALERTING.md` bagian 8) |
| Tepi jaringan | `verify.sh` dan `verify-db-roles` lulus di produksi |
| WhatsApp nyata | di produksi: QR, kirim/terima, kirim gambar, riwayat webhook; pesan grup masuk muncul, balasan teks dari dashboard sampai ke grup, grup tidak aktif tidak tersimpan di dashboard, kirim lampiran dari dashboard ke grup, balasan dari ponsel muncul, grup yang dimatikan tidak bisa dikirimi (2026-12-07) |
| Cadangan database | harian ke drive terpisah dari disk sistem; latihan pemulihan lulus |
| Cadangan media | salinan harian ke disk sistem terpasang 2026-12-07; satu jalan manual, jumlah berkas sumber dan salinan sama (1 = 1) |
| Alarm | pemantau Telegram aktif; notifikasi pendaftaran diuji |

## Gerbang
| # | Gerbang | Status | Yang kurang |
|---|---|---|---|
| 1 | Server, DNS, TLS | Terpenuhi | -- |
| 2 | Cadangan, termasuk salinan di luar host | Sebagian | **Tidak ada salinan di luar server** (salinan flashdisk diputuskan tidak dipakai). Server hilang = data hilang. Tanpa WAL/PITR, RPO 24 jam |
| 3 | Kunci master tersimpan di dua tempat, sidik jari dicatat | Belum terpenuhi | Per 2026-12-07 pemilik menyatakan kunci hanya ada di server. Perlu salinan di luar server. Kehilangan kunci = semua sesi harus dipair ulang |
| 4 | Rilis lulus uji pada commit yang dirilis | Sebagian | CI GitHub ditunda (penagihan akun); jalankan `ci-test.sh` lokal dan catat hasilnya tiap rilis |
| 5 | Pemantau di server produksi | Sebagian | Tanpa heartbeat dari luar host: server mati total tidak menghasilkan alarm (ditunda). Uji kegagalan di server ini dan notifikasi *Tunnel Health* belum tercatat |
| 6 | Uji nyata di produksi | Sebagian | Kanal alarm workspace dan satu ekspor kecil belum tercatat diuji di produksi |

## Risiko terbuka
-   **Salinan media** ada di server yang sama (disk lain). Jalan otomatis pertama lewat cron dan pemulihan media belum tercatat.
-   **Chat grup** (ADR-067): grup hanya-admin dan kolom grup pada ekspor belum dikonfirmasi di produksi.
-   **Berkas di chat**: dashboard tidak menampilkan atau mengunduh foto/dokumen, hanya keterangannya; berkas masuk tidak disimpan.
-   **Tab lama setelah rilis**: dashboard memberi tahu "versi baru tersedia" (diperiksa tiap 5 menit dan saat tab dibuka lagi), tetapi tidak memuat ulang sendiri. Tab yang dibuka sebelum rilis pemberitahuan ini belum memilikinya.
-   **Beban**: belum ada uji beban (`LOAD_TEST_PLAN.md` baru rencana); ambang alarm A11/A12/A17/A23 masih sementara.
-   **Ekspor besar**: belum diuji pada 200 ribu baris atau DB jarak jauh.
-   **Latihan rotasi kunci** belum dilakukan (prosedur dan CLI ada dan bertes).
-   **Satu host = satu titik gagal**. Pulih lewat cadangan, bukan failover.
-   Pemantauan tahap 2 (antrean, outbox, RLS dari DB) belum ada.
-   Pembatasan Cloudflare Access untuk `/platform*` belum dipasang (ditunda).

## Risiko produk (bukan teknis)
WAZAP memakai WhatsApp Web tidak resmi (Baileys). Nomor dapat dibatasi atau diblokir, terutama pada pengiriman massal atau pola mirip spam; ini di luar kendali kode. Sampaikan ke pelanggan, dan jangan menjanjikan jaminan ketersediaan nomor.

## Disarankan berikutnya
Salinan luar server (database dan media), konfirmasi penyimpanan kunci master, heartbeat luar, lalu uji beban dan penyetelan ulang ambang alarm.
