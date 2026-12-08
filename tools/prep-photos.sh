#!/bin/zsh
# Подготовка порции фото тетради для расшифровки агентами.
#   tools/prep-photos.sh <ГГГГ-ММ-ДД> [--raw NN,NN] <фото1> [фото2 ...]
# Порядок фото = порядок номеров 01, 02, … (лучше по датам в тетради).
# --raw NN — для фото, снятых боком/разворотом, где EXIF-поворот мешает: флаг ориентации сбрасывается.
# Результат (папка fotos/ в .gitignore, в git и на сайт не попадает):
#   fotos/<дата>/orig/NN-<имя>.jpg   оригиналы
#   fotos/<дата>/up/NN.jpg           фото в правильной ориентации
#   fotos/<дата>/strips/…            полосы в полном разрешении с перекрытием (почерк мелкий)
#   fotos/<дата>/work/               расшифровки и черновики агентов
set -euo pipefail
ROOT=${0:A:h:h}
BATCH=$1; shift
RAW=""
if [[ ${1:-} == --raw ]]; then RAW=",$2,"; shift 2; fi
CROP=$ROOT/tools/crop
[[ -x $CROP && $CROP -nt $ROOT/tools/crop.swift ]] || swiftc -O $ROOT/tools/crop.swift -o $CROP
FD=$ROOT/fotos/$BATCH
mkdir -p $FD/orig $FD/up $FD/strips $FD/work
i=1
for f in "$@"; do
  n=$(printf "%02d" $i)
  cp "$f" "$FD/orig/$n-${f:t:r}.jpg"
  cp "$f" "$FD/up/$n.jpg"
  if [[ $RAW == *",$n,"* ]]; then
    python3 -I - "$FD/up/$n.jpg" <<'EOF'
import struct, sys
f = sys.argv[1]; b = bytearray(open(f, 'rb').read()); i = b.find(b'Exif\x00\x00')
if i >= 0:
    base = i + 6; t = b[base:]; E = '<' if t[:2] == b'II' else '>'
    off = struct.unpack(E + 'I', bytes(t[4:8]))[0]; cnt = struct.unpack(E + 'H', bytes(t[off:off + 2]))[0]
    for k in range(cnt):
        p = base + off + 2 + 12 * k
        if struct.unpack(E + 'H', bytes(b[p:p + 2]))[0] == 0x0112:
            b[p + 8:p + 10] = struct.pack(E + 'H', 1)
    open(f, 'wb').write(b)
EOF
  fi
  read W H <<< "$($CROP $FD/up/$n.jpg --info)"
  if (( H >= W )); then
    # книжная: три полосы сверху вниз с перекрытием
    sh=$(( H * 3 / 8 )); step=$(( (H - sh) / 2 ))
    letters=(a b c)
    for k in 0 1 2; do
      $CROP $FD/up/$n.jpg $FD/strips/$n-${letters[$((k+1))]}.jpg 0 $(( k * step )) $W $sh >/dev/null
    done
  else
    # альбомная (разворот): левая и правая страница, каждая верх и низ
    hw=$(( W * 21 / 40 )); hh=$(( H * 5 / 9 ))
    for side in L R; do
      x=0; [[ $side == R ]] && x=$(( W - hw ))
      $CROP $FD/up/$n.jpg $FD/strips/$n-$side-a.jpg $x 0 $hw $hh >/dev/null
      $CROP $FD/up/$n.jpg $FD/strips/$n-$side-b.jpg $x $(( H - hh )) $hw $hh >/dev/null
    done
  fi
  echo "$n ← ${f:t} (${W}×${H})"
  i=$((i + 1))
done
echo "Готово: $FD"
