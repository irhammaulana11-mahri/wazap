#!/usr/bin/env bash
# Salinan cermin pustaka media ke perangkat lain (ADR-066). Dipanggil backup-run.sh; dapat dijalankan sendiri.
# Env wajib   : MEDIA_BACKUP_SOURCE (folder media), MEDIA_BACKUP_DIR (tujuan, di perangkat LAIN)
# Env opsional: RETENTION_DAYS(14) BACKUP_MIN_FREE_MB(500)
# Hasil: $MEDIA_BACKUP_DIR/current (cermin) dan deleted/<YYYYMMDD> (berkas yang hilang dari sumber; paling lama RETENTION_DAYS sejak dihapus).
# Kode keluar 0 = berhasil; 1 = gagal (baris terakhir = alasan) dan tidak ada salinan yang dihapus.
set -uo pipefail
die() { echo "GAGAL: $*"; exit 1; }
SRC="${MEDIA_BACKUP_SOURCE:-}"; DEST="${MEDIA_BACKUP_DIR:-}"; KEEP="${RETENTION_DAYS:-14}"; MIN_FREE="${BACKUP_MIN_FREE_MB:-500}"
[ -n "$SRC" ] || die "MEDIA_BACKUP_SOURCE belum diisi"
[[ "$SRC" == /* && "$DEST" == /?* ]] || die "MEDIA_BACKUP_SOURCE dan MEDIA_BACKUP_DIR harus jalur absolut"
[[ "$KEEP" =~ ^[0-9]+$ ]] && [ "$KEEP" -ge 2 ] || die "RETENTION_DAYS harus bilangan bulat >= 2"
command -v rsync >/dev/null 2>&1 || die "rsync tidak terpasang"
[ -d "$SRC" ] || die "sumber media tidak ada: $SRC"
files="$(find "$SRC" -type f ! -name '*.tmp-*' -printf . 2>/dev/null)" || die "sumber media tidak dapat dibaca seluruhnya: $SRC (periksa izin dan drive)"
umask 077
mkdir -p "$DEST/current" "$DEST/deleted" 2>/dev/null && [ -w "$DEST/current" ] || die "tujuan salinan media tidak dapat ditulis: $DEST"
[ "$(stat -c %d "$SRC")" != "$(stat -c %d "$DEST")" ] || die "tujuan $DEST satu perangkat dengan sumber: drive rusak akan menghilangkan keduanya"
# Sumber yang mendadak kosong lebih mungkin drive/folder bermasalah daripada penghapusan sungguhan: jangan dicerminkan.
if [ -z "$files" ] && [ -n "$(find "$DEST/current" -type f -print -quit)" ]; then
  die "sumber media kosong padahal salinan berisi; bila memang semua berkas sudah dihapus, kosongkan $DEST/current secara manual"
fi
need=$(( $(du -sm "$SRC" | cut -f1) - $(du -sm "$DEST/current" | cut -f1) )); [ "$need" -gt 0 ] || need=0
free="$(df -Pm "$DEST" | awk 'NR==2{print $4}')"
[ "${free:-0}" -ge $(( need + MIN_FREE )) ] || die "ruang bebas di $DEST hanya ${free:-?} MB (butuh $(( need + MIN_FREE )) MB)"
today="$(date -u +%Y%m%d)"
rsync -a --delete --backup --backup-dir="$DEST/deleted/$today" --exclude='*.tmp-*' "$SRC/" "$DEST/current/"; rc=$?
# 24 = berkas hilang saat disalin (dihapus pengguna di tengah jalan): bukan kegagalan.
[ "$rc" -eq 0 ] || [ "$rc" -eq 24 ] || die "rsync gagal (kode $rc)"
cutoff="$(date -u -d "$(( KEEP - 1 )) days ago" +%Y%m%d)"
for d in "$DEST"/deleted/*/; do
  n="$(basename "$d")"
  [[ "$n" =~ ^[0-9]{8}$ ]] && [ "$n" -le "$cutoff" ] && rm -rf "${DEST:?}/deleted/$n"
done
echo "OK salinan media: $(find "$DEST/current" -type f | wc -l) berkas di $DEST/current"
