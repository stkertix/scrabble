# Rencana Pengembangan Game Scrabble

## Tujuan

Membuat game Scrabble yang mudah dimainkan, dengan aturan inti yang benar, antarmuka yang nyaman, dan struktur kode yang memungkinkan penambahan mode permainan di kemudian hari.

## Keputusan Implementasi MVP

- Platform: aplikasi web dengan Node.js tanpa dependensi runtime tambahan.
- Multiplayer waktu nyata: Server-Sent Events untuk pembaruan server ke pemain dan HTTP untuk aksi pemain; server menjadi sumber kebenaran.
- Kamus MVP: English dengan daftar kata umum tertanam. Ini cukup untuk prototipe, tetapi perlu diganti/diperluas dengan kamus berlisensi yang lebih lengkap sebelum rilis publik.
- Distribusi ubin dan nilai poin: varian English standar; antarmuka dan instruksi berbahasa Indonesia.
- Tukar ubin: tersedia jika kantong berisi setidaknya 7 ubin. Permainan berakhir setelah dua putaran penuh tanpa langkah kata, atau saat kantong kosong dan pemain menghabiskan raknya.
- Sesi permainan disimpan di `data/rooms.json`; token sesi di browser memungkinkan pemain tersambung kembali.
- Untuk bermain melalui internet, aplikasi perlu ditempatkan pada server yang dapat dijangkau semua pemain. Hosting publik memerlukan HTTPS.

## Ruang Lingkup MVP

- Multiplayer daring waktu nyata untuk 2–4 pemain. Permainan tetap berjalan bergiliran; perubahan papan, skor, dan giliran tersinkron ke semua pemain secara langsung.
- Sediakan ruang permainan yang dapat dibuat dan dimasuki pemain lain, dengan kode atau tautan undangan.
- Setiap giliran memiliki timer; jika habis, giliran dilewati otomatis dan keadaan diperbarui ke semua pemain.
- Host dapat menutup ruang dan mengakhiri akses semua pemain ke ruang tersebut.
- Tampilkan status pemain yang terhubung dan tangani pemain yang terputus sementara agar dapat bergabung kembali ke permainan yang sama.
- Sediakan mode lokal pass-and-play sebagai opsi tambahan bila sesuai dengan platform.
- Papan 15 × 15 dengan kotak bonus standar: huruf ganda/tiga, kata ganda/tiga, dan kotak tengah sebagai bonus kata ganda.
- Kantong berisi 100 ubin dengan distribusi huruf dan nilai poin yang dapat dikonfigurasi.
- Rak pemain berisi hingga 7 ubin; isi ulang setelah giliran yang sah.
- Pemain dapat memasang satu atau beberapa ubin dalam satu giliran, selama membentuk kata yang tersambung secara horizontal atau vertikal.
- Pemeriksaan kata menggunakan kamus yang dipilih sebelum implementasi. Untuk MVP, tetapkan satu bahasa kamus dan tampilkan bahasa tersebut dengan jelas.
- Skor giliran memperhitungkan nilai huruf, bonus kotak, kata silang, dan bonus 50 poin untuk menggunakan 7 ubin sekaligus.
- Aksi giliran: pasang ubin, tukar ubin (jika stok mencukupi), atau lewat.
- Tombol batal/atur ulang untuk langkah yang belum dikonfirmasi; konfirmasi langkah sebelum skor dan giliran diterapkan.
- Permainan berakhir ketika kantong kosong dan seorang pemain menghabiskan ubinnya, atau semua pemain berturut-turut lewat. Terapkan pengurangan poin ubin tersisa dan tampilkan pemenang.
- Simpan pengaturan dan, bila sederhana, sediakan pemulihan permainan yang sedang berlangsung setelah halaman dimuat ulang.

## Di Luar MVP

- Akun permanen, matchmaking publik, dan leaderboard.
- Bot dengan tingkat kesulitan berbeda.
- Chat, turnamen, kosmetik, dan monetisasi.
- Dukungan beberapa bahasa sekaligus. Siapkan konfigurasi agar bahasa tambahan dapat dimasukkan kemudian.

## Alur Pemain

1. Host membuat ruang permainan, memilih jumlah pemain dan bahasa kamus, lalu membagikan kode atau tautan undangan.
2. Pemain lain bergabung; ruang menampilkan daftar pemain dan status koneksi. Host memulai permainan setelah pemain siap.
3. Game membagikan 7 ubin kepada setiap pemain dan menentukan pemain pertama.
4. Pemain aktif menyusun ubin di papan, melihat pratinjau kata serta perkiraan skor, lalu mengonfirmasi atau membatalkan langkah.
5. Server memvalidasi langkah. Jika sah, perubahan papan, skor, rak pemain, dan giliran dikirim waktu nyata ke semua pemain.
6. Game menjelaskan alasan langkah yang ditolak kepada pemain aktif. Pemain yang terputus dapat bergabung kembali dan menerima keadaan permainan terbaru.
7. Saat permainan berakhir, semua pemain melihat skor akhir, pemenang, dan opsi membuat permainan baru.

## Aturan dan Validasi

- Langkah pertama harus melewati kotak tengah.
- Semua ubin baru dalam satu giliran harus berada pada satu baris atau kolom tanpa celah di antara ubin yang dipasang; ubin yang sudah ada boleh mengisi bagian rangkaian tersebut.
- Setelah langkah pertama, setidaknya satu ubin baru harus bersambung dengan ubin di papan.
- Setiap kata utama dan kata silang yang terbentuk harus ada di kamus. Ubin kosong (blank) bernilai 0 dan dapat mewakili huruf pilihan pemain.
- Bonus kotak hanya berlaku pada ubin yang baru dipasang.
- Tukar ubin hanya tersedia bila jumlah ubin di kantong memenuhi aturan yang dipilih; dokumentasikan keputusan aturan ini sebelum implementasi.
- Definisikan perilaku untuk kata satu huruf, tanda baca, huruf beraksen, dan kamus yang tidak tersedia sebelum rilis.

## Rancangan Teknis

- Pisahkan **mesin aturan** dari antarmuka agar validasi, pembentukan kata, dan perhitungan skor dapat digunakan tanpa bergantung pada UI.
- Gunakan server sebagai sumber kebenaran untuk keadaan permainan, giliran, validasi langkah, dan skor; klien mengirim aksi lalu menerima pembaruan keadaan.
- Gunakan komunikasi waktu nyata (misalnya WebSocket) untuk pembaruan papan, skor, giliran, kehadiran pemain, dan status koneksi.
- Simpan batas waktu giliran pada server agar hitung mundur konsisten dan giliran otomatis dilewati ketika waktu habis.
- Setiap aksi harus terkait dengan ruang, pemain, dan giliran yang berlaku; tolak aksi ganda atau aksi dari pemain yang bukan giliran aktif.
- Simpan keadaan permainan di server agar sesi dapat dipulihkan setelah pemain terputus atau memuat ulang aplikasi.
- Tentukan autentikasi/identitas minimum untuk MVP, misalnya nama pemain dan token sesi ruang, serta batasi akses pemain pada ruangnya.
- Model inti: `GameState`, `Player`, `Tile`, `BoardCell`, `Move`, dan konfigurasi kamus/ubin.
- Representasikan papan sebagai grid 15 × 15; simpan bonus kotak sebagai konfigurasi tetap dan ubin sebagai keadaan permainan.
- Buat alur langkah sebagai transaksi: susun sementara → validasi → konfirmasi dan catat skor, atau batalkan tanpa mengubah keadaan permainan.
- Simpan konfigurasi distribusi ubin dan nilai poin dalam data terpisah agar mudah disesuaikan dengan bahasa/varian.
- Jika preferensi pemain disimpan di perangkat, gunakan format versioned agar dapat berkembang tanpa mengganggu sesi permainan di server.
- Teknologi UI belum ditentukan; pilih setelah memeriksa kebutuhan platform dan struktur aplikasi yang akan dibuat.

## Tahapan Pengerjaan

### 1. Tetapkan aturan, data, dan kebutuhan multiplayer

- Pilih platform, bahasa kamus MVP, sumber kamus, aturan untuk tukar ubin, teknologi/server waktu nyata, serta kebutuhan hosting.
- Siapkan distribusi ubin, nilai poin, daftar kotak bonus, serta beberapa skenario permainan untuk validasi.

**Hasil:** spesifikasi aturan, data konfigurasi, dan alur ruang permainan yang disetujui.

### 2. Bangun mesin permainan

- Implementasikan pembuatan permainan, pembagian ubin, pengelolaan giliran, dan kantong ubin.
- Implementasikan pembentukan kata dari papan, validasi posisi, pemeriksaan kamus, dan kalkulasi skor.
- Implementasikan tukar ubin, lewat, kondisi akhir, dan skor akhir.

**Hasil:** aturan permainan dapat dijalankan terpisah dari UI.

### 3. Buat antarmuka MVP

- Buat layar membuat/bergabung ke ruang, lobi pemain, papan, rak pemain, indikator giliran/skor/koneksi, dan layar hasil.
- Dukung pemilihan ubin dan penempatan lewat klik/tap; sediakan cara yang jelas untuk membatalkan dan mengonfirmasi langkah.
- Dukung drag-and-drop ubin dari rak ke papan serta kontrol yang nyaman pada perangkat sentuh.
- Sediakan kontrol host untuk menutup ruang dan beri tahu seluruh pemain.
- Pada layout desktop, alokasikan sekitar 65% lebar area permainan untuk papan dan 35% untuk panel ubin/skor; susun ulang menjadi satu kolom pada layar kecil.
- Satukan rak ubin dan kontrol giliran di satu panel, gunakan scoreboard yang ringkas, dan izinkan ubin sementara dipindahkan sebelum langkah dikonfirmasi.
- Tampilkan pratinjau kata, skor, pesan validasi, dan pembaruan dari aksi pemain lain tanpa memuat ulang halaman.
- Pastikan layout dapat digunakan pada ukuran layar target.

**Hasil:** beberapa pemain dapat memainkan satu permainan daring dari awal sampai selesai dengan pembaruan keadaan waktu nyata.

### 4. Tangani koneksi dan pemulihan sesi

- Simpan keadaan permainan aktif di server dan pulihkan saat pemain bergabung kembali.
- Tangani koneksi terputus, percobaan sambung ulang, pemain yang keluar, dan keadaan saat host terputus.
- Pastikan aksi yang tertunda tidak diterapkan dua kali setelah koneksi pulih.

**Hasil:** pemain dapat kembali ke ruang dan melanjutkan permainan dengan keadaan yang konsisten.

### 5. Poles dan rilis

- Rapikan aksesibilitas, instruksi aturan, keadaan kosong/error, dan umpan balik interaksi.
- Tinjau performa, ukuran aset/data kamus, dan pengalaman pada perangkat target.
- Siapkan petunjuk menjalankan aplikasi dan catatan batasan versi MVP.

**Hasil:** versi MVP siap digunakan dan diserahkan.

## Kriteria Selesai

- Pemain dapat memulai dan menyelesaikan permainan tanpa keadaan papan atau skor yang tidak konsisten.
- Langkah yang sah dan tidak sah diputuskan sesuai aturan yang disepakati; kata silang ikut divalidasi dan dihitung.
- Bonus kata/huruf hanya diterapkan pada ubin baru dan hasilnya dapat ditelusuri oleh pemain.
- Tukar ubin, lewat, pengisian ulang rak, akhir permainan, dan penghitungan poin sisa berjalan sesuai spesifikasi.
- UI selalu menunjukkan pemain aktif, skor, ubin di rak, dan hasil validasi langkah.
- Pemain mendapat pesan yang cukup jelas untuk memperbaiki langkah yang tidak sah.
- 2–4 pemain dapat membuat atau bergabung ke ruang dan menerima pembaruan papan, skor, serta giliran secara waktu nyata.
- Hanya pemain yang berhak dapat memainkan giliran; aksi tidak sah atau duplikat tidak mengubah keadaan permainan.
- Pemain yang tersambung kembali menerima keadaan terbaru tanpa menggandakan langkah atau skor.
- Timer 2 menit dimulai ulang pada awal setiap giliran dan server otomatis melewati giliran yang waktunya habis.
- Host dapat menutup ruang; semua pemain di ruang tersebut diberi tahu dan tidak bisa lagi mengakses ruang yang sudah dihapus.
- Papan dan kontrol dapat digunakan tanpa halaman melampaui tinggi window pada ukuran desktop umum; input ubin mendukung drag-and-drop dan sentuhan.

## Risiko dan Keputusan Terbuka

- **Bahasa dan lisensi kamus:** pilih sumber kamus yang boleh didistribusikan bersama aplikasi; aturan kata berbeda antarbahasa.
- **Varian aturan:** distribusi ubin dan skor berbeda menurut bahasa/edisi. Jangan mengunci konfigurasi sebelum varian MVP ditetapkan.
- **Ukuran kamus:** kamus lokal membuat permainan bisa dimainkan offline tetapi dapat menambah ukuran aplikasi.
- **Koneksi dan sinkronisasi:** gangguan jaringan dapat membuat klien memiliki keadaan lama; server harus menjadi sumber kebenaran dan menyediakan alur sambung ulang.
- **Keputusan hosting:** multiplayer waktu nyata membutuhkan layanan server yang selalu tersedia; tentukan biaya dan cara deployment sebelum rilis.
- **Input di perangkat kecil:** papan 15 × 15 perlu tetap mudah dibaca dan dipasang ubinnya pada layar sempit.
- **Ruang lingkup:** matchmaking publik dan bot tetap di luar MVP agar fokus pada ruang undangan dan permainan inti.

## Urutan Prioritas

1. Aturan inti, papan, ubin, kata silang, dan skor yang benar.
2. Ruang undangan dan sinkronisasi multiplayer waktu nyata yang andal.
3. Alur permainan dari membuat ruang sampai permainan selesai.
4. Kejelasan UI, pesan validasi, aksesibilitas, dan pemulihan koneksi.
5. Bot, matchmaking publik, serta bahasa tambahan sebagai pengembangan lanjutan.
