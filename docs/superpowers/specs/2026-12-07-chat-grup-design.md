# Rancangan: baca dan kirim chat grup WhatsApp

Tanggal: 2026-12-07. Status: **disetujui 2026-12-07**, dikerjakan bertahap. Mengubah ADR-020 (grup diabaikan).

## Tujuan
Pengguna workspace dapat membaca pesan grup WhatsApp tertentu dan mengirim pesan ke grup itu, lewat dashboard,
REST API, webhook, dan realtime. Kegunaan (jawaban pemilik): memantau pekerjaan, bukan siaran massal.

**Bukan tujuan (versi 1):** membuat grup, mengelola anggota, keluar/masuk grup, mention, balas-kutip, reaksi,
unduh media masuk, riwayat sebelum grup diaktifkan, kirim massal ke grup,
status terkirim/dibaca per anggota, saluran (newsletter) dan komunitas sebagai fitur tersendiri.

Mention, balas-kutip, reaksi, kelola anggota, kirim massal, dan status dibaca dikerjakan bertahap sesudahnya,
masing-masing dengan rancangan sendiri.

## Pesan dari ponsel (keputusan pemilik: harus tampil)
Berlaku untuk chat 1:1 dan grup aktif. Disimpan sebagai pesan keluar berstatus `SENT` tanpa `job_id`; statusnya
tidak berubah ke terkirim/dibaca. Tidak memicu webhook (agar bot tidak bereaksi); dashboard diberi tahu lewat
event realtime `message.phone_sent`. Pesan yang dikirim saat WAZAP sedang tidak tersambung tidak muncul, sama
seperti pesan masuk saat ini.

## Pendekatan
| Pendekatan | Untung rugi |
|---|---|
| **Aktifkan per grup, memakai tabel chat dan antrean yang ada (usulan)** | tidak ada yang berubah sampai OWNER mengaktifkan grup; retensi, ekspor, dan isolasi tenant yang ada ikut berlaku |
| Semua grup otomatis | tanpa pengaturan, tetapi data banyak orang luar tersimpan, volume besar, dan integrasi dapat membalas di grup mana saja |
| Tabel dan antrean grup terpisah | jalur 1:1 tidak tersentuh, tetapi retensi, ekspor, realtime, dan kirim harus dibuat dua kali |

## Aturan produk
-   Grup **mati secara bawaan**. Pesan dari grup yang tidak aktif dibuang seperti sekarang.
-   Mengaktifkan/mematikan grup: OWNER. Membaca: semua peran. Mengirim: OWNER dan MEMBER.
-   API key: `messages:read` membaca, `messages:send` mengirim. API key tidak dapat mengaktifkan grup.
-   Mengirim hanya ke grup aktif. Klien memakai `group_id` milik WAZAP, bukan JID WhatsApp.
-   Mematikan grup menghentikan pesan baru dan pengiriman; riwayat tetap sampai retensi (30 hari isi, 180 hari baris).
-   Pesan grup yang masih antre saat grup dimatikan atau ditinggalkan menjadi `FAILED`.
-   Event webhook dan realtime baru: `message.group_incoming`. `message.incoming` **tetap hanya 1:1**, supaya bot
    balas otomatis yang sudah ada tidak tiba-tiba membalas di grup. Endpoint berlangganan `*` ikut menerima event
    baru, tetapi hanya setelah ada grup yang diaktifkan.

## Data
-   Tabel baru `wa_groups`: `tenant_id`, `session_id`, `group_jid`, `subject`, `participant_count`,
    `announce_only`, `enabled`, `left_at`. RLS ENABLE+FORCE seperti tabel lain.
-   `wa_chats`: kolom jenis (`private` | `group`) dan tautan ke `wa_groups`; `contact_phone` selalu kosong untuk
    grup, sehingga daftar Kontak tidak berubah.
-   `wa_messages`: `sender_name`, `sender_phone` (bila diketahui; anggota ber-LID bisa tanpa nomor).
-   `message_queue`: tujuan berupa nomor **atau** `group_id`, tepat salah satu.
-   Daftar anggota grup **tidak disimpan**; hanya pengirim pada pesan yang tersimpan.
-   Pencermin pesan keluar dan pembuat event masuk (trigger) harus membedakan grup; `resolve_chat` hanya untuk 1:1.

## Antarmuka
-   `POST /sessions/:id/groups/sync`: minta engine mengambil daftar grup dari WhatsApp (202; sesi harus CONNECTED).
-   `GET /sessions/:id/groups`, `PATCH /groups/:id` `{enabled}`.
-   `POST /messages/send` dan `send-media`: menerima `group_id` sebagai ganti `to`. `send-bulk` menolak grup.
-   `GET /chats` memuat jenis chat dan nama grup; pesan grup memuat pengirim.
-   Ekspor pesan menambah kolom jenis chat, nama grup, dan pengirim.
-   Dashboard: halaman pengaturan grup per sesi (sinkron, aktifkan), daftar chat dengan penanda grup, nama pengirim
    di tiap gelembung, composer terkunci bila grup hanya-admin dan nomor sesi bukan admin.

## Engine dan adapter
-   Adapter mendapat `listGroups()` dan pengiriman ke JID grup. Metadata grup di-cache agar tiap kirim tidak
    meminta ulang ke WhatsApp.
-   Pemeriksaan "nomor terdaftar" diganti pemeriksaan "masih anggota dan boleh menulis".
-   Pengirim dikenali dari `participant` dan `participantAlt` (nomor vs LID).
-   Perubahan nama grup dan keluar dari grup memperbarui `wa_groups`.
-   Jeda antar kirim per sesi tetap berlaku.

## Privasi dan risiko
-   Anggota grup bukan pelanggan layanan: nama, nomor, dan isi pesan mereka tersimpan untuk grup aktif. Halaman
    `/privacy` harus menyebutnya sebelum fitur dinyalakan, dan dashboard mengingatkan OWNER saat mengaktifkan.
-   Mengirim ke grup dapat menaikkan risiko nomor dibatasi WhatsApp.
-   Pesan masuk atau dari ponsel yang terjadi saat sesi terputus tidak tersimpan (perilaku yang sudah ada).
-   Belum ada uji beban; satu grup ramai dapat menghasilkan jauh lebih banyak pesan daripada chat 1:1.

## Tahapan
Tiap tahap dapat dirilis sendiri dan baru dimulai setelah yang sebelumnya diuji dengan WhatsApp nyata.
1.  **Baca:** data, sinkron daftar grup, aktifkan per grup, terima pesan, pesan dari ponsel, webhook/realtime, tampilan.
2.  **Kirim teks** ke grup aktif.
3.  **Kirim media**, ekspor, dan dokumentasi `/docs`.

## Selesai bila
Tes otomatis (adapter tiruan) membuktikan: grup tidak aktif tidak menyimpan apa pun; isolasi tenant; izin per
peran; `message.incoming` tidak berubah; 1:1 tidak berubah. Lalu uji nyata pada satu grup percobaan, serta ADR,
kontrak API, OpenAPI, RUNBOOK, dan halaman privasi diperbarui.
