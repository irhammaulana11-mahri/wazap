# Chat grup tahap 3 (media, ekspor, `/docs`) --- rencana

**Spec:** `docs/superpowers/specs/2026-12-07-chat-grup-design.md`. Disetujui 2026-12-07.

1. `POST /messages/send-media` menerima `group_id` (tepat satu dengan `to`); aturan grup sama dengan teks. `bulk` tetap menolak.
2. Ekspor: kolom baru DITAMBAHKAN DI UJUNG agar kolom lama tidak bergeser. `messages`: `chat_type, group_name, sender_name, sender_phone`;
   `chats`: `chat_type, group_name`; `outbound`: `group_name`. Untuk grup `contact_name`/`contact_phone` kosong. `contacts` tidak berubah.
3. `/docs`: bagian grup, event `message.group_incoming`, kode galat. Tes `/docs` mencocokkan nama event bergaris bawah.
4. Dashboard: lampiran pada chat grup.

**Review Focus:** lampiran tidak boleh terbawa saat pindah chat; media ke grup yang dimatikan ditolak; idempotensi media `to` tidak berubah;
nama pengirim berawalan `=` pada CSV dinetralkan; filter ekspor tetap per workspace.

Di luar cakupan: tombol "Kirim" di Pustaka Media tetap hanya ke nomor.
