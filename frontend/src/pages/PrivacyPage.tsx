import React from 'react';
import { Link } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta';
import { ShieldCheck, ArrowLeft } from 'lucide-react';

const RESPONSIBLE_NAME = 'Irham';
const CONTACT_EMAIL = 'irhammaulana11@gmail.com';

export const PrivacyPage: React.FC = () => {
  usePageMeta(
    'Kebijakan Privasi',
    'Informasi pemrosesan data, masa retensi, dan pihak ketiga pada layanan WAZAP WhatsApp Gateway.'
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 py-10 px-4 sm:px-6 font-sans antialiased">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex items-center justify-between gap-4">
          <Link
            to="/login"
            className="inline-flex items-center gap-2 text-xs font-bold text-emerald-400 hover:text-emerald-300 transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Halaman Masuk</span>
          </Link>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 space-y-6 shadow-2xl">
          <div className="flex items-start gap-3.5 border-b border-slate-800 pb-5">
            <div className="p-2.5 rounded-2xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
                Kebijakan Privasi WAZAP Gateway
              </h1>
              <p className="text-xs text-slate-400 mt-1">
                Terakhir diperbarui: 4 Desember 2026
              </p>
            </div>
          </div>

          <section className="space-y-2 text-xs sm:text-sm text-slate-300 leading-relaxed">
            <h2 className="text-sm sm:text-base font-bold text-white">1. Penanggung Jawab Data</h2>
            <p>
              Pengelola layanan ini adalah <strong className="text-white">{RESPONSIBLE_NAME}</strong>. Untuk pertanyaan terkait data pribadi atau penghapusan data, hubungi{' '}
              <a
                href={`mailto:${CONTACT_EMAIL}`}
                className="font-semibold text-emerald-400 hover:text-emerald-300 underline"
              >
                {CONTACT_EMAIL}
              </a>
              .
            </p>
          </section>

          <section className="space-y-2 text-xs sm:text-sm text-slate-300 leading-relaxed">
            <h2 className="text-sm sm:text-base font-bold text-white">2. Data yang Diproses</h2>
            <ul className="list-disc list-inside space-y-1 text-slate-300">
              <li>Email dan nama akun pengguna serta identitas workspace.</li>
              <li>Nomor telepon tujuan, nama kontak, pengirim pesan masuk, dan isi pesan yang dikirim atau diterima melalui gateway.</li>
              <li>Pesan yang diketik langsung di ponsel atau WhatsApp Web pada nomor yang tersambung, agar riwayat percakapan lengkap.</li>
              <li>Untuk grup WhatsApp yang diaktifkan oleh pemilik workspace: nama grup serta nama, nomor, dan isi pesan anggota yang mengirim. Grup lain tidak disimpan.</li>
              <li>Berkas media yang diunggah ke Pustaka Media workspace.</li>
              <li>Log audit aktivitas akun, alamat IP pada log keamanan dan server, serta riwayat pengiriman webhook.</li>
              <li>Kredensial sesi WhatsApp yang disimpan dalam bentuk terenkripsi.</li>
            </ul>
          </section>

          <section className="space-y-2 text-xs sm:text-sm text-slate-300 leading-relaxed">
            <h2 className="text-sm sm:text-base font-bold text-white">3. Masa Retensi Bawaan Sistem</h2>
            <ul className="list-disc list-inside space-y-1 text-slate-300">
              <li>Isi pesan dibersihkan otomatis setelah <strong>30 hari</strong>; metadata baris pesan disimpan <strong>180 hari</strong>.</li>
              <li>Riwayat pengiriman webhook disimpan selama <strong>30 hari</strong>.</li>
              <li>Permintaan bergabung tim disimpan selama <strong>90 hari</strong>.</li>
              <li>Workspace yang dihapus dapat dipulihkan dalam masa tenggang <strong>30 hari</strong> sebelum dibersihkan permanen.</li>
              <li>Log audit keamanan disimpan selama <strong>365 hari</strong>.</li>
              <li>Berkas media disimpan hingga dihapus oleh pengguna workspace.</li>
              <li>Cadangan basis data disimpan selama <strong>14 hari</strong>.</li>
              <li>Berkas media juga dicadangkan harian; berkas media yang dihapus masih ada di cadangan hingga <strong>14 hari</strong>.</li>
            </ul>
          </section>

          <section className="space-y-2 text-xs sm:text-sm text-slate-300 leading-relaxed">
            <h2 className="text-sm sm:text-base font-bold text-white">4. Pemrosesan oleh Pihak Ketiga</h2>
            <ul className="list-disc list-inside space-y-1 text-slate-300">
              <li>
                Pesan yang Anda kirim diteruskan melalui jaringan <strong>WhatsApp</strong> sebagai penyedia layanan pesan pihak ketiga.
              </li>
              <li>
                Lalu lintas web aplikasi melewati jaringan <strong>Cloudflare</strong>.
              </li>
              <li>
                Pemberitahuan kepada pengelola layanan (pendaftaran workspace baru, peristiwa keamanan, dan perubahan di konsol pengelola) dikirim melalui <strong>Telegram</strong> (pihak ketiga). Isinya dapat memuat alamat email yang disamarkan, nama workspace, alamat IP pengelola, dan rincian perubahan.
              </li>
              <li>
                Bila pengguna workspace mengatur alarm, ringkasan alarm dikirim ke tujuan yang mereka pilih (Telegram atau alamat webhook).
              </li>
              <li>
                Data event pesan dan status sesi diteruskan ke URL webhook eksternal yang didaftarkan sendiri oleh pengguna workspace.
              </li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
};
