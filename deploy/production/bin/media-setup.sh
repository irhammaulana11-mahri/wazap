#!/usr/bin/env bash
# Menyiapkan penyimpanan PUSTAKA MEDIA (ADR-059) tanpa sudo: membuat folder (0700), memeriksa dapat ditulis dan ruang bebas, lalu menulis MEDIA_STORAGE_DIR ke api.env DAN worker.env
# (API menyimpan unggahan; worker/engine membaca saat mengirim dan menyapu berkas yatim). Kedua berkas diperiksa dulu: bila salah satunya bermasalah TIDAK ADA yang diubah.
# Cadangan api.env.bak-<waktu> dan worker.env.bak-<waktu> (0600) dibuat sebelum menulis. Tidak menimpa nilai berbeda yang sudah ada.
#
# Pemakaian:   MEDIA_DIR=/srv/data/wazap/media DRY_RUN=1 deploy/production/bin/media-setup.sh   lalu tanpa DRY_RUN
# Folder media dan folder induk yang belum ada (mis. /srv/data/wazap) DIBUAT oleh skrip ini (sudo sekali bila mount milik root; MEDIA_NO_SUDO=1 mematikannya).
# Env: MEDIA_DIR(/var/lib/wazap/media; jalur absolut) MEDIA_MOUNTPOINT(bila diisi, drive HARUS ter-mount) WAZAP_ENV_DIR(/var/lib/wazap/env) MIN_FREE_MB(1024; peringatan bila ruang bebas lebih kecil)
# Setelah berhasil: pm2 restart wazap-api wazap-engine --update-env   (restart worker memutus sesi WhatsApp 10-15 dtk; kembali sendiri tanpa QR; lakukan di jam sepi).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../../.." && pwd)"
DIR="${WAZAP_ENV_DIR:-/var/lib/wazap/env}"; MEDIA="${MEDIA_DIR:-/var/lib/wazap/media}"; MNT="${MEDIA_MOUNTPOINT:-}"; MIN="${MIN_FREE_MB:-1024}"
API_ENV="$DIR/api.env"; WORKER_ENV="$DIR/worker.env"
die() { echo "GAGAL: $*" >&2; exit 2; }
[[ "$MEDIA" == /* ]] || die "MEDIA_DIR harus jalur absolut (didapat: $MEDIA)"
[[ "$MEDIA" =~ ^[A-Za-z0-9_./@+-]+$ ]] || die "MEDIA_DIR hanya boleh memuat huruf, angka, dan _ . / @ + - (tanpa spasi atau karakter khusus)"
case "$MEDIA/" in /var/www/*|/tmp/*|/var/tmp/*|"$ROOT"/*) die "MEDIA_DIR tidak boleh di dalam webroot (/var/www), folder sementara, atau repo kode ($ROOT): berkas pelanggan tidak boleh tersaji publik atau ikut ter-commit" ;; esac
[ -z "$MNT" ] || { mountpoint -q "$MNT" || die "MEDIA_MOUNTPOINT $MNT bukan titik mount aktif (drive belum ter-mount?)"; case "$MEDIA/" in "$MNT"/*) ;; *) die "MEDIA_DIR ($MEDIA) harus berada di bawah MEDIA_MOUNTPOINT ($MNT)" ;; esac; }
for f in "$API_ENV" "$WORKER_ENV"; do [ -f "$f" ] && [ -r "$f" ] && [ -w "$f" ] || die "berkas env tidak ada atau tidak dapat dibaca/ditulis: $f (jalankan sebagai pengguna aplikasi, bukan sudo)"; done
cur() { grep -E '^MEDIA_STORAGE_DIR=' "$1" | head -1 | cut -d= -f2- | tr -d "\"' " || true; }
need=0
for f in "$API_ENV" "$WORKER_ENV"; do
  v="$(cur "$f")"
  if [ -z "$v" ]; then need=1; elif [ "$v" != "$MEDIA" ]; then die "$f sudah memuat MEDIA_STORAGE_DIR=$v (berbeda dari $MEDIA): tidak ditimpa; ubah manual bila sengaja memindahkan (berkas lama TIDAK ikut pindah)"; fi
done
# Folder yang belum ada (mis. /srv/data/wazap dan /srv/data/wazap/media pada drive baru) dibuat dari yang paling atas: pertama tanpa hak lebih; bila mount milik root, memakai sudo SEKALI
# per folder dengan kepemilikan ke pengguna ini (pola sama dengan backup-setup.sh). MEDIA_NO_SUDO=1 mematikan jalan sudo (folder harus dibuat manual).
MISSING=(); p="$MEDIA"; while [ ! -d "$p" ] && [ "$p" != / ]; do MISSING=("$p" "${MISSING[@]}"); p="$(dirname "$p")"; done
me="$(id -un)"; grp="$(id -gn)"
if [ "${DRY_RUN:-0}" = 1 ]; then
  if [ "${#MISSING[@]}" -gt 0 ]; then echo "[dry-run] folder yang akan dibuat (0700): ${MISSING[*]}  (bila mount milik root, memakai sudo satu kali per folder dengan kepemilikan ke $me; MEDIA_NO_SUDO=1 menonaktifkannya)"; else echo "[dry-run] folder $MEDIA sudah ada"; fi
  echo "[dry-run] memeriksa $MEDIA dapat ditulis dan ruang bebas (peringatan < ${MIN} MB)"
  echo "[dry-run] cadangan lalu menambahkan MEDIA_STORAGE_DIR=$MEDIA ke $API_ENV dan $WORKER_ENV (0600) bila belum ada"
  echo "[dry-run] lalu: pm2 restart wazap-api wazap-engine --update-env"; exit 0
fi
umask 077
for d in "${MISSING[@]}"; do
  install -d -m 700 "$d" 2>/dev/null && continue
  [ "${MEDIA_NO_SUDO:-0}" != 1 ] || die "tidak dapat membuat $d tanpa hak lebih (mount milik root). Buat manual: sudo install -d -m 700 -o $me -g $grp $d"
  echo "Membuat $d butuh hak lebih (mount milik root): memakai sudo SEKALI dan menyerahkan kepemilikan ke $me." >&2
  sudo install -d -m 700 -o "$me" -g "$grp" "$d" || die "tidak dapat membuat $d (sudo gagal). Buat manual: sudo install -d -m 700 -o $me -g $grp $d"
done
chmod 700 "$MEDIA"
T="$(mktemp "$MEDIA/.uji-tulis.XXXXXX")" || die "$MEDIA tidak dapat ditulis oleh $me (folder milik pengguna lain?). Perbaiki: sudo chown -R $me:$grp $MEDIA"; rm -f "$T"
free="$(df -Pm "$MEDIA" | awk 'NR==2{print $4}')"
[ "${free:-0}" -ge "$MIN" ] || echo "PERINGATAN: ruang bebas hanya ${free:-?} MB di $MEDIA (< ${MIN} MB): kuota penyimpanan workspace dapat melampaui ruang disk nyata" >&2
echo "Folder media siap: $MEDIA (0700), ruang bebas ${free:-?} MB." >&2
ts="$(date -u +%Y%m%dT%H%M%SZ)"
for f in "$API_ENV" "$WORKER_ENV"; do
  [ -z "$(cur "$f")" ] || { echo "$f sudah memuat nilai yang sama: tidak diubah." >&2; continue; }
  cp -p "$f" "$f.bak-$ts"; chmod 600 "$f.bak-$ts"
  tmp="$(mktemp "$DIR/.env.XXXXXX")"; chmod 600 "$tmp"
  { grep -v -E '^MEDIA_STORAGE_DIR=' "$f" || true; printf 'MEDIA_STORAGE_DIR=%s\n' "$MEDIA"; } > "$tmp"
  mv -f "$tmp" "$f"; chmod 600 "$f"
  echo "$f diperbarui (0600); cadangan: $f.bak-$ts (hapus bila tidak diperlukan)." >&2
done
[ "$need" = 1 ] || echo "Tidak ada perubahan berkas env." >&2
echo "Langkah berikut: pm2 restart wazap-api wazap-engine --update-env   (restart worker memutus sesi WhatsApp 10-15 dtk lalu kembali sendiri tanpa QR; lakukan di jam sepi)." >&2
echo "Catatan: media TIDAK ikut cadangan database (backup-run.sh); pantau ruang drive (alarm disk di monitor.env) dan lihat RUNBOOK P23." >&2
