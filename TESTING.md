# TESTING — SenpaiAI

Ngày khảo sát: 16/12/2026. Căn cứ là mã nguồn trong working tree hiện tại, không suy ra trạng thái triển khai từ tên nhánh hoặc báo cáo cũ. Đây là kế hoạch và sổ kiểm thử; **chưa thực thi các test case trong lượt biên soạn này**.

## Mục lục

1. [Mục đích và phạm vi](#1-mục-đích-và-phạm-vi)
2. [Chuẩn bị môi trường](#2-chuẩn-bị-môi-trường)
3. [Quy ước chung](#3-quy-ước-chung)
4. [Test case chức năng](#4-test-case-chức-năng)
5. [Kiểm thử riêng cho web](#5-kiểm-thử-riêng-cho-web)
6. [Kiểm thử riêng cho mobile](#6-kiểm-thử-riêng-cho-mobile)
7. [Kiểm thử API](#7-kiểm-thử-api)
8. [Kiểm thử phi chức năng](#8-kiểm-thử-phi-chức-năng)
9. [Kịch bản đầu-cuối](#9-kịch-bản-đầu-cuối)
10. [Hồi quy và smoke test](#10-hồi-quy-và-smoke-test)
11. [Báo cáo lỗi và tổng hợp kết quả](#11-báo-cáo-lỗi-và-tổng-hợp-kết-quả)
12. [Giới hạn, rủi ro và giả định](#12-giới-hạn-rủi-ro-và-giả-định)

## 1. Mục đích và phạm vi

Kiểm tra chức năng, tính toàn vẹn dữ liệu, phân quyền và khả năng phục hồi của React web (`frontend/`), FastAPI (`backend/`) và Expo Android/iOS (`mobile/`). Web/mobile dùng chung PostgreSQL và API; dữ liệu lưu riêng trên thiết bị phải được kiểm tra riêng. Chất lượng câu tiếng Nhật cần người có chuyên môn đối chiếu, không dùng việc HTTP 200 làm bằng chứng nội dung đúng.

Nguồn đã đối chiếu: [SenpaiAI.md](SenpaiAI.md), [README.md](README.md), [OLLAMA_GUIDE.md](OLLAMA_GUIDE.md), [env.example](backend/env.example), [Compose](docker-compose.yml), [web router](frontend/src/App.tsx), [backend registration](backend/app/main.py), toàn bộ khai báo route trong [API](backend/app/api/), [mobile root](mobile/app/_layout.tsx), [mobile tabs](mobile/app/(tabs)/_layout.tsx), màn hình, API adapter và storage liên quan. Code được ưu tiên khi tài liệu cũ mâu thuẫn.

### 1.1. Kiểm kê trang web

| Nhóm | Route → component |
| --- | --- |
| Xác thực | `/login` → Login, chứa cả đăng nhập/đăng ký; chưa đăng nhập thì mọi route khác chuyển về đây |
| Đầu vào | `/placement` → Placement; PlacementGate bao ngoài phần đã đăng nhập |
| Chat | `/chat`, `/chat/:conversationId` → Chat |
| Ngữ pháp | `/grammar` → Grammar; `/grammar/practice` → GrammarPractice; `/grammar/lessons`, `/grammar/lessons/:lessonId` → GrammarLessons |
| Thư viện | `/library` → Library |
| Trò chơi | `/games` → GameHub; `/games/:gameId` → MiniGame; `/games/kanji` chuyển tới `/kanji?mode=study` |
| Quiz | `/quiz`, `/quiz/manual`, `/quiz/upload`, `/quiz/play` → Quiz, QuizManual, QuizUpload, QuizPlay |
| Flashcard | `/flashcard`, `/flashcard/manual`, `/flashcard/play` → Flashcard, FlashcardManual, FlashcardPlay; `/flashcard/learn`, `/flashcard/test`, `/flashcard/stats`, `/flashcard/:deckId` → FlashcardPage theo view |
| Kanji | `/kanji` → Kanji; học/tra/nhận dạng/luyện viết là chế độ/thành phần trong trang |
| Cá nhân | `/profile` → Profile; `/analytics` → Analytics; `/settings` → Settings |
| Điểm/nhắc học | `/shop` → ThemeShop; `/daily` → DailyChallenge; `/settings/reminders` → RemindersSettings |
| Nghe | `/listening` → ListeningLessons; `/listening/:id` → ListeningPlayer |
| Phỏng vấn | `/interview` → InternshipRoleplay; `/internship` chuyển tới `/interview` |
| Trang học | `/today` → Today; `/mistakes` → MistakeNotebook |
| Mặc định | `/` và route không khớp sau đăng nhập chuyển `/today` |

### 1.2. Kiểm kê màn hình mobile

Các tên dưới đây là route Expo tương đối với `mobile/app/`; component ở `mobile/src/screens/`.

| Điều hướng | Route → màn hình |
| --- | --- |
| Khởi động/auth | `index`; `(auth)/login`, `(auth)/register` → AuthScreen; `+not-found` |
| Năm tab | `(tabs)/daily` → DailyScreen; `chat` → ChatListScreen; `library` → LibraryScreen; `practice` → PracticeScreen; `personal/index` → ProfileScreen |
| Cá nhân | `(tabs)/personal/settings` → SettingsScreen; `export-data` → ExportScreen; `theme-shop` → ThemeShopScreen |
| Chat | `conversation/[id]` → ConversationScreen; `chat-folders` → ChatFoldersScreen |
| Thư viện | `library-document/[id]` → LibraryDetailScreen; `library-editor` → LibraryEditorScreen |
| Ngữ pháp | `grammar` → GrammarScreen; `grammar-lesson/[id]` → GrammarLessonScreen; `grammar-progress` → GrammarProgressScreen |
| Luyện nghe và lộ trình | `listening` → ListeningScreen; `listening/[id]` → ListeningLessonScreen; `listening-editor` → ListeningEditorScreen; `learning` → LearningScreen |
| Giọng nói | `voice` → VoiceScreen |
| Kanji | `kanji` → KanjiScreen; `kanji/[character]` → KanjiDetailScreen; `kanji-quiz` → KanjiQuizScreen; `kanji-write` → KanjiWritingScreen |
| Study cục bộ | `study/index` → StudyHubScreen; `study/quiz` → StudyLibraryScreen; `study/editor` → StudyEditorScreen; `study/import` → StudyImportScreen; `study/quiz-play` → QuizPlayScreen; `study/flashcard-play` → FlashcardPlayScreen |
| Flashcard server | `study/flashcard`, `study/flashcard-detail`, `study/flashcard-editor`, `study/flashcard-learn`, `study/flashcard-test`, `study/flashcard-stats` → các view CloudFlashcardsScreen |
| Đầu vào/ngày | `placement` → PlacementScreen; `daily-exercise` → DailyExerciseScreen |
| Nhắc/thông báo | `notifications` → NotificationsScreen; `reminder-settings` → ReminderSettingsScreen |
| Minigame | `games/index` → MiniGamesScreen; `games/[game]` → MiniGameScreen |

Mobile có màn luyện nghe và lộ trình học riêng, cùng phát audio trong bài hằng ngày và placement. Kiểm thử phỏng vấn và trang Analytics tổng hợp qua web. Các mốc triển khai cũ trong SenpaiAI.md phản ánh trạng thái tại ngày ghi nhận.

Không thực hiện trong tài liệu này: phát hành store, mua hàng bằng tiền thật, pentest chuyên sâu, kiểm định JLPT chính thức, huấn luyện lại CNN, chứng nhận độ chính xác AI hay thử tải trên dữ liệu người dùng thật. Không có test luồng thành công cho chức năng chưa nối được từ UI/API đang chạy.

## 2. Chuẩn bị môi trường

### 2.1. Điều kiện và cấu hình

Dùng database thử nghiệm riêng và tài khoản có thể xóa. Python 3.11 theo README; PostgreSQL 15 theo Compose, có quyền tạo extension `pg_trgm`; Node thỏa `mobile/package.json`: `^22.13.0 || ^24.3.0 || >=26.0.0`. Cài dependency theo lockfile, không tự nâng SDK. Mobile hiện khai báo Expo `~58.0.23`, React Native `0.88.1`; khả năng chạy Expo Go phải kiểm chứng trên bản cài thực tế.

| Nơi | Biến cần xác nhận |
| --- | --- |
| backend/.env | `DATABASE_URL`, `SECRET_KEY` riêng; `ALGORITHM=HS256`; `ACCESS_TOKEN_EXPIRE_MINUTES=30`, `REFRESH_TOKEN_EXPIRE_DAYS=14` theo mẫu |
| Backend AI | `LLM_PROVIDER=ollama`, `OLLAMA_BASE_URL=http://localhost:11434`, `OLLAMA_MODEL=gemma:2b`; chuẩn bị `nomic-embed-text` cho index RAG. OpenAI chỉ thử khi chủ động cấu hình provider/key riêng |
| Backend dữ liệu | `CHROMA_PERSIST_DIRECTORY`; `SEED_BUNDLED_GRAMMAR`; trạng thái migration/seed/index phải lấy từ script kiểm tra, không suy từ cờ seed |
| Kết nối | `ALLOWED_HOSTS` gồm host/IP backend thực tế; `ALLOWED_ORIGINS` gồm origin web cổng 3000; khởi động lại backend khi đổi |
| Điểm/ngày | `APP_TIMEZONE=Asia/Ho_Chi_Minh`, `DAILY_ITEM_WEIGHTS`, `MINIGAME_DAILY_COIN_CAP=100`; `ENABLE_DEV_REWARDS=false` để kiểm thử quyền thông thường |
| Nhắc/web push | `REMINDERS_ENABLED`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`; thiếu VAPID thì đánh dấu Chặn phần Web Push, không chặn thông báo trong app |
| Nghe | `VOICEVOX_URL=http://localhost:50021`, `LISTENING_MEDIA_DIR=./media/audio`, `LISTENING_VOICEVOX_SPEAKER_ID=1`; cần audio thật đã tạo |
| Thời hạn AI | `GRAMMAR_ANALYSIS_AI_SECONDS`, `GRAMMAR_ANALYSIS_RULES_SECONDS`, `GRAMMAR_ANALYSIS_CACHE_SECONDS`, `GRAMMAR_AI_TIMEOUT_SECONDS=45`, `GRAMMAR_AI_HOURLY_LIMIT=100` |
| frontend/.env | `VITE_API_BASE_URL=http://localhost:8000` (không thêm /api theo env.example); `VITE_UNLOCK_ALL_THEMES=false` khi thử quyền mua |
| mobile/.env | `EXPO_PUBLIC_API_URL=http://<IP_LAN>:8000/api`; public bundle config, không chứa bí mật |

Không lấy mật khẩu từ `.env` cá nhân để đưa vào báo cáo. Các khóa mặc định trong env/Compose chỉ là mẫu local.

### 2.2. Chạy riêng backend/frontend

Ví dụ PowerShell, chạy từ gốc repo. Chỉ sao chép env nếu chưa có; tạo DB thử rỗng trước và sửa DATABASE_URL đúng DB đó.

```powershell
python -m venv backend/venv
.\backend\venv\Scripts\python.exe -m pip install -r backend/requirements.txt
if (-not (Test-Path backend/.env)) { Copy-Item backend/env.example backend/.env }
if (-not (Test-Path frontend/.env)) { Copy-Item frontend/env.example frontend/.env }
if (-not (Test-Path mobile/.env)) { Copy-Item mobile/.env.example mobile/.env }
ollama serve
```

Nếu Ollama đã chạy thì không mở thêm instance. Trong terminal khác:

```powershell
ollama pull gemma:2b
ollama pull nomic-embed-text
.\backend\scripts\setup_data.ps1 -Download -External
.\backend\scripts\setup_data.ps1 -CheckOnly
```

Setup chạy migration và các nhóm dữ liệu có phụ thuộc; `-Download` cho phép tải nguồn OpenJLPT đã ghim, `-External` cho phép dùng Ollama/VOICEVOX đang có, **không cài model tự động**. Xem [thiết lập dữ liệu](docs/THIET_LAP_DU_LIEU.md). Mã kiểm tra 2 hoặc nhóm SKIP cần đọc lý do, đánh dấu Chặn nhóm tương ứng. Từ `backend/` có thể kiểm tra/chạy trực tiếp:

```powershell
.\venv\Scripts\python.exe -m alembic upgrade head
.\venv\Scripts\python.exe scripts/setup_data.py --download --external
.\venv\Scripts\python.exe scripts/data_status.py
.\venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Dùng `alembic heads/current` để xác nhận revision hiện tại; không đóng đinh revision 0025 trong README (repo còn migration tới 0034). Không stamp/drop để vượt lỗi. Startup cảnh báo thiếu dữ liệu không thay thế quy trình setup.

Terminal frontend:

```powershell
cd frontend
npm ci
npm run dev
```

Mở `http://localhost:3000`, `http://localhost:8000/docs`, `/health`. Health chỉ chứng minh tiến trình phản hồi, không chứng minh DB, CNN, RAG hay audio sẵn sàng.

### 2.3. Docker Compose

`docker compose up -d` là lệnh toàn hệ thống có sẵn nhưng command backend cũ tự pull model, migrate và gọi `populate_data.py`; không chọn làm quy trình seed lặp. Compose còn có đặt tên container cố định và đặt chỗ GPU NVIDIA cho Ollama: tên project riêng không tự giải quyết xung đột container/cổng; máy không có NVIDIA cần override phù hợp trong môi trường thử.

Quy trình kiểm soát theo README, từ gốc repo, với DB/volume thử nghiệm:

```powershell
docker compose -p senpai-qa up -d postgres
docker compose -p senpai-qa build backend
docker compose -p senpai-qa run --rm --no-deps -v "${PWD}/shared-games:/shared-games:ro" backend python scripts/setup_data.py --download --external
docker compose -p senpai-qa run --rm --no-deps -v "${PWD}/shared-games:/shared-games:ro" backend python scripts/data_status.py
docker compose -p senpai-qa run --rm --no-deps --service-ports backend uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Trước setup external, khởi động `ollama`, `voicevox` bằng Compose khi môi trường hỗ trợ; pull hai model qua Ollama của container (ví dụ `docker compose exec ollama ollama pull gemma:2b`, tương tự embedding). Nếu chỉ chạy postgres thì nhóm index/audio phụ thuộc external sẽ chưa sẵn sàng. Trong container dùng hostname `postgres`, `ollama`, `voicevox`, không dùng localhost của host.

Terminal khác: `docker compose -p senpai-qa up -d --no-deps frontend`; backend terminal trước phải đang chạy. Compose mount các volume DB/Chroma/model/media; kiểm tra chúng dùng cùng môi trường với setup. Không xóa volume để xử lý lỗi cổng. Biến Compose không tự đồng nhất với backend/.env; xác nhận cấu hình có hiệu lực trong container, đặc biệt SECRET_KEY/TrustedHost khi thử điện thoại. Quy trình Docker này là hướng dẫn từ repo, chưa chạy xác minh trong lượt viết.

### 2.4. Mobile, Android và iPhone

Giữ `frontend/`, `shared-games/`, `mobile/` cạnh nhau vì có import dùng chung. Trong `mobile/`:

```powershell
npm ci
npm run start:clean
```

| Thiết bị | EXPO_PUBLIC_API_URL | Chạy |
| --- | --- | --- |
| Android Studio Emulator | `http://10.0.2.2:8000/api` | Mở emulator, kiểm tra `adb devices`; `npm run android` hoặc bấm a trong Expo |
| Android thật | `http://<IPv4-LAN-PC>:8000/api` | Cùng Wi-Fi, Expo Go hỗ trợ SDK dự án, quét QR |
| iPhone thật | `http://<IPv4-LAN-PC>:8000/api` hoặc HTTPS backend | Quét QR bằng Camera/Expo Go, cấp Local Network khi cần |
| iOS Simulator trên Mac | `http://localhost:8000/api` khi backend cùng máy | Xcode/Simulator; `npm run ios`; Windows không chạy iOS Simulator |

URL bắt buộc kết thúc bằng `/api`, không có credential/query/fragment. Sau đổi env dừng Metro rồi chạy lại `npm run start:clean`. Điện thoại thật không dùng localhost. Trên chính điện thoại mở `http://IP-LAN:8000/health`; kiểm tra TrustedHost, mạng riêng, VPN và firewall cổng 8000 nếu lỗi. `npm run backend:check` trên PC phải dùng URL mà PC truy cập được, không dùng địa chỉ dành riêng emulator.

Nếu Expo Go không tương thích, dùng development build theo `mobile/eas.json`:

```text
npx eas-cli login
npx eas-cli env:create --name EXPO_PUBLIC_API_URL --value https://BACKEND-THU/api --environment development --visibility plaintext
npx eas-cli build --platform android --profile development
npx eas-cli build --platform ios --profile development
npm run start:dev
```

Chọn lệnh cho nền tảng cần thử; iPhone build cần ký/đăng ký thiết bị phù hợp, profile `development-simulator` dành simulator. Cài artifact rồi nối Metro. Thay đổi plugin/native config cần build lại. Dùng HTTP LAN theo config dev hiện có, HTTPS cho backend công khai. `npm run start:tunnel` chỉ tunnel Metro, không tunnel backend. Không coi export bundle là đã cài/chạy thành công trên thiết bị.

### 2.5. Dữ liệu và tài khoản test

Không có tài khoản QA cố định được bảo đảm. Tạo A, B và D (D dùng reset/xóa) bằng UI/API, tên/email duy nhất theo lần chạy: `qa_a_<run>`, `qa_b_<run>`, email `qa_a_<run>@example.com`; mật khẩu thử đủ validation, quản lý riêng không ghi vào issue. Không dùng tài khoản thật.

| Mã fixture | Nội dung/chuẩn bị |
| --- | --- |
| F1 | A/B mới, không có dữ liệu; D chứa ít nhất một chat, một lượt ngữ pháp, một bộ flashcard, điểm/ngày và nhắc học |
| F2 | Tài liệu system seed; A tạo personal tiêu đề QA-RAG-A, nội dung token duy nhất `QA_PRIVATE_A_7319: nghĩa của từ thử là hoa tím`; B tạo token `QA_PRIVATE_B_8246`; lưu ID |
| F3 | Quiz 2 câu với 4 lựa chọn khác nhau; đúng câu 1, sai câu 2 → 1/2 = 50%; thẻ 2 mặt 日/mặt trời, 月/mặt trăng |
| F4 | File có sẵn `mobile/docs/samples/study/quiz-valid.xlsx`, `quiz-missing-columns.xlsx`, `quiz-invalid-rows.xlsx`, flashcard tương ứng; JSON/CSV mẫu cùng thư mục. Kiểm tra số dòng thực tế trước chạy |
| F5 | Tạo trong thư mục tạm ngoài repo: XLSX chỉ header; file 0 byte; file giả .xlsx; study 5 MiB và 5 MiB+1; library 10 MiB và 10 MiB+1; text 50.000/50.001 ký tự |
| F6 | Kanji dự kiến: N5 日/月/人, N4 持/待, N3 政/経. Chỉ gắn nhãn cấp khi API dữ liệu trả đúng; nếu không chọn chữ cùng cấp từ API. Cặp dễ nhầm 日/目, 土/士, 未/末, 持/待 |
| F7 | Câu `私は毎日日本語を勉強しています。`; câu dịch `Hôm nay tôi học tiếng Nhật.`; Unicode `Tiếng Việt: ắ ộ đ — 日本語・カタカナ 😀` |
| F8 | Bài nghe có audio thật; một URL YouTube hợp lệ nếu thử video; URL công khai nhỏ có quyền truy cập để fetch. Các ca gián đoạn dùng proxy/mock cục bộ hoặc dịch vụ QA riêng |
| F9 | Ghi JSON model-info, supported/template, data_status, số lượng từng cấp và trạng thái index trước chạy; không dùng con số coverage từ báo cáo tháng trước |

Tách ca phá hủy dữ liệu khỏi E2E đang chạy. Chỉ dọn tài khoản/fixture vừa tạo sau khi giữ bằng chứng; không sửa dữ liệu seed hệ thống.

### 2.6. Ma trận đề xuất

Đây là lựa chọn bao phủ, không phải tuyên bố các phiên bản sau đã được hỗ trợ thực nghiệm. Ghi phiên bản thực tế, OS, DPI và build trong lần chạy.

| Nền tảng | Cấu hình tối thiểu của đợt QA |
| --- | --- |
| Web Windows | Chrome và Edge tại 1366×768, 1920×1080; Firefox ít nhất 1366×768 |
| Web macOS | Safari 1440×900; kiểm tra tải file, audio, Web Push theo khả năng trình duyệt |
| Web hẹp | Chrome 360×800, 390×844, tablet 768×1024; thêm 320 px và 200% zoom cho biên |
| Android | Emulator 360×800; máy thật khoảng 393×873 và máy nhỏ 320×640 dp; điều hướng nút/cử chỉ |
| iPhone | SE khoảng 375×667 pt, máy có tai thỏ 390×844 pt, máy lớn 430×932 pt; ít nhất một máy thật |
| Mobile mở rộng | Xoay ngang, font hệ thống lớn, một OS thấp nhất mà build hỗ trợ và một OS của thiết bị mới trong nhóm QA |

## 3. Quy ước chung

- Mã `BOTH-<NHÓM>-nn` cho một kịch bản có thể chạy trên cả hai; `WEB-`, `MOB-`, `API-`, `NFR-`, `E2E-` cho phạm vi riêng. Mỗi lần chạy Android/iOS, trình duyệt và biến thể phải có bản ghi kết quả riêng.
- Cao: auth, dữ liệu, quyền, luồng demo chính; Trung bình: biên/phục hồi/tính năng phụ; Thấp: trình bày ít ảnh hưởng.
- Trạng thái: **Chưa kiểm thử**, **Đạt**, **Không đạt**, **Chặn**. Hai cột Web/Mobile trong các bảng dưới là ô ghi kết quả: `—` ban đầu = Chưa kiểm thử, thay `✔` khi Đạt, `✘` khi Không đạt, `Chặn:<lý do>` khi thiếu điều kiện; `không áp dụng` cho nền tảng không có luồng. Không dùng ✘ để chỉ chức năng chưa triển khai.
- A/B/D, F1–F9 tham chiếu mục 2.5. Bước có “API” thực hiện bằng Swagger/công cụ HTTP của QA, không giả định có nút UI. Kết quả kỹ thuật phải đối chiếu Network/log/GET đọc lại.
- Khi ca yêu cầu thử biên hoặc cả hai hướng, lưu từng bộ input/output; chỉ Đạt nếu tất cả biến thể đạt. Tiêu chí bảo mật/sản phẩm là chuẩn chấp nhận: code hiện vi phạm vẫn ghi Không đạt, không đổi kỳ vọng để hợp thức hóa lỗi.
- Không retry POST chưa biết kết quả một cách mù quáng. Xác minh server đã ghi hay chưa; với endpoint có khóa idempotency thử lại đúng khóa.
- Mỗi lỗi ghi mã case, commit/build, thiết bị, thời gian/múi giờ, fixture/ID, bước, mong đợi/thực tế, HTTP/status/request ID đã ẩn token, ảnh/video và mức độ ảnh hưởng. Chặn phải nêu cách mở chặn.

## 4. Test case chức năng

### 4.1. Tài khoản và phiên

Nguồn: `auth.py`, `auth_sessions`, schema UserCreate/UserUpdate, dịch vụ auth web và `mobile/src/auth/`. Reset giữ điểm/ngày và bộ thẻ, chỉ xóa tiến độ được liệt kê trong response.

| Mã | Tiền điều kiện | Các bước thực hiện | Kết quả mong đợi | Web (✔/✘/không áp dụng) | Mobile (✔/✘/không áp dụng) | Ưu tiên |
| --- | --- | --- | --- | --- | --- | --- |
| BOTH-AUTH-01 | F1; chưa đăng nhập | 1. Mở Login/AuthScreen, chọn đăng ký; 2. nhập tên/email mới, mật khẩu và xác nhận; 3. gửi; 4. mở hồ sơ | Một user mới (201); đăng nhập được; hồ sơ khớp dữ liệu, không lộ hash/refresh token trên màn hình | — | — | Cao |
| BOTH-AUTH-02 | Chưa đăng ký | 1. Lần lượt bỏ trống, email sai, tên quá ngắn, mật khẩu dưới 6 ký tự, xác nhận khác; 2. gửi mỗi biến thể | Form chỉ rõ trường lỗi; không tạo user; nếu gọi API bỏ qua UI thì validation theo schema (422) | — | — | Cao |
| BOTH-AUTH-03 | A đã tồn tại | 1. Đăng ký lại email A với tên mới; 2. thử tên A với email mới | 400 cho email/tên trùng; không tạo bản sao; UI giữ thông tin cần sửa | — | — | Cao |
| BOTH-AUTH-04 | A | 1. Đăng nhập bằng email; 2. đăng xuất; 3. đăng nhập bằng username; 4. nhập sai mật khẩu | Hai cách đúng thành công; sai trả 401 và không vào vùng riêng tư | — | — | Cao |
| BOTH-AUTH-05 | A đang đăng nhập | 1. Gửi nhiều GET khi access token hết hạn nhưng refresh còn hạn; 2. đọc lại hồ sơ | Refresh hợp lệ xoay token; request tiếp tục trong phiên A, không tạo vòng lặp 401 hay trộn cache | — | — | Cao |
| BOTH-AUTH-06 | Phiên QA; lưu refresh cũ ngoài log công khai | 1. Làm mới; 2. dùng lại refresh cũ qua API; 3. thử refresh hết hạn/ngẫu nhiên | Refresh bị xoay không cấp tiếp token hợp lệ; token sai/hết hạn bị từ chối; UI yêu cầu xác thực lại khi không khôi phục được | — | — | Cao |
| BOTH-AUTH-07 | A; B có chat khác | 1. Logout; 2. Back/deep link vào hồ sơ/chat; 3. mở lại; 4. đăng nhập B | Về đăng nhập sau logout; dữ liệu riêng A không xuất hiện trong B; refresh logout không dùng lại được | — | — | Cao |
| BOTH-AUTH-08 | A | 1. Xem Profile; 2. sửa username/mục tiêu; 3. lưu; 4. tải lại/mở máy khác | GET /auth/me và UI có cùng giá trị; lưu không thay current_jlpt_level khi chỉ sửa mục tiêu | — | — | Cao |
| BOTH-AUTH-09 | A/B | 1. Đổi tên A thành tên B; 2. hủy form; 3. qua API đổi current_jlpt_level sang cấp khác | Tên trùng báo 400, không lưu; hủy giữ cũ; đổi cấp trực tiếp trả 403 jlpt_level_requires_placement | — | — | Cao |
| BOTH-AUTH-10 | A có F2/F3 | 1. Xuất JSON, ZIP và báo cáo HTML qua Settings/Export hoặc API tương ứng; 2. mở file; 3. tìm tên/token riêng A | File đọc được đúng định dạng; chỉ có dữ liệu A và phần được export hỗ trợ; không có hash/token; ZIP giải nén được; HTML không chạy nội dung script | — | — | Cao |
| BOTH-AUTH-11 | D có dữ liệu; ghi snapshot trước reset | 1. Hủy xác nhận reset; 2. xác nhận reset; 3. GET chat/flashcard/rewards/daily | Hủy không đổi dữ liệu; reset xóa chat/lượt luyện và tiến độ thẻ theo reset_items; giữ folders, decks/cards, điểm, daily, reminder theo preserved_items; không nhận điểm lần hai | — | — | Cao |
| BOTH-AUTH-12 | D riêng | 1. Hủy xóa; 2. xác nhận xóa tài khoản; 3. thử đăng nhập và dùng token/refresh cũ; 4. B truy cập ID tài liệu D | Hủy không xóa; xóa 204; không đăng nhập/refresh được; tài liệu/vector riêng D không truy cập được; B không mất dữ liệu | — | — | Cao |
| BOTH-AUTH-13 | A, proxy ngắt request cập nhật | 1. Lưu hồ sơ trong lúc mất mạng; 2. bật mạng, đọc GET /auth/me trước thử lại | UI báo lỗi và không tự báo đã lưu; giá trị phản ánh server; không đổi cấp/mục tiêu ngoài ý muốn | — | — | Cao |

### 4.2. Trò chuyện, từ điển và lịch sử

Nguồn: `chat.py`, `chat_conversations.py`, `chat_feedback.py`, Chat.tsx và ConversationScreen. Tra từ/trắc nghiệm trong câu hỏi chat là nội dung phản hồi; không có nút quiz chat chuyên biệt được bảo đảm.

| Mã | Tiền điều kiện | Các bước thực hiện | Kết quả mong đợi | Web (✔/✘/không áp dụng) | Mobile (✔/✘/không áp dụng) | Ưu tiên |
| --- | --- | --- | --- | --- | --- | --- |
| BOTH-CHAT-01 | A; AI/RAG sẵn sàng | 1. Tạo hội thoại; 2. hỏi nghĩa 食べる; 3. hỏi tiếp ví dụ với từ vừa hỏi; 4. mở lại hội thoại | Có câu trả lời tiếng Nhật/Việt phù hợp ngôn ngữ; câu tiếp giữ ngữ cảnh; lịch sử có đúng hai lượt và cùng conversation_id | — | — | Cao |
| BOTH-CHAT-02 | A; F7 | 1. Gửi ô trắng; 2. dán Unicode F7; 3. gửi liên tiếp cùng nút khi đang chờ | Ô trắng không gửi; Unicode không mất ký tự; nút chờ không tạo lượt trùng từ double tap | — | — | Cao |
| BOTH-CHAT-03 | A; có từ trong dictionary | 1. Hỏi “Tra từ 食べる: cách đọc và nghĩa”; 2. yêu cầu 2 câu trắc nghiệm từ vựng; 3. đối chiếu đáp án với tài liệu nguồn | Cách đọc/nghĩa đúng nguồn; nếu có quiz thì có đáp án nhất quán; thiếu cơ sở phải báo không chắc, không bịa nguồn hay coi quiz là điểm lưu server | — | — | Cao |
| BOTH-CHAT-04 | A có ít nhất 3 hội thoại | 1. Tìm từ có trong tiêu đề/nội dung; 2. thử token không tồn tại; 3. tải thêm trang | Chỉ hội thoại A phù hợp; tìm rỗng có trạng thái trống; tải thêm không trùng/bỏ sót ID | — | — | Cao |
| BOTH-CHAT-05 | A có hội thoại | 1. Đổi tên; 2. ghim; 3. tạo thư mục, chuyển hội thoại, sắp thứ tự; 4. tải lại | Tên/ghim/folder/thứ tự được giữ và trùng GET tương ứng | — | — | Cao |
| BOTH-CHAT-06 | A có thư mục chứa 2 hội thoại | 1. Xóa folder nhưng giữ hội thoại; 2. tạo lại folder và chọn xóa kèm hội thoại; 3. kiểm tra GET | Lần 1 chuyển hội thoại ra ngoài folder; lần 2 xóa đúng các hội thoại đã xác nhận; không ảnh hưởng folder khác | — | — | Cao |
| BOTH-CHAT-07 | A có ít nhất 35 tin | 1. Mở tin cũ bằng tải thêm; 2. gửi tin mới; 3. cuộn lên rồi có phản hồi | Không lặp/mất tin; tin mới nằm đúng hội thoại; vị trí xem tin cũ không nhảy khiến không đọc được | — | — | Cao |
| BOTH-CHAT-08 | A/B có hội thoại riêng | 1. A mở/đổi/xóa conversation_id B qua API; 2. B đọc lại | 404 hoặc từ chối theo quyền trước nội dung; không trả snippet/tin/metadata B; dữ liệu B giữ nguyên | — | — | Cao |
| BOTH-CHAT-09 | A có hội thoại dùng thử | 1. Hủy xóa; 2. xóa hội thoại; 3. GET lại ID; 4. thử API xóa một tin và clear history với fixture mới | Hủy giữ nguyên; xóa 204; ID không đọc được; clear chỉ xóa lịch sử A, không ảnh hưởng B | — | — | Cao |
| BOTH-CHAT-10 | A; proxy trì hoãn/AI dừng | 1. Gửi một câu cần AI; 2. chờ timeout; 3. bật lại AI; 4. đọc lịch sử trước gửi lại | Có trạng thái chờ rồi fallback có nhãn hoặc lỗi/503; không treo vô hạn; không hiện câu trả lời bịa là thành công; retry không tạo lượt trùng không biết trước | — | — | Cao |
| WEB-CHAT-11 | A ở Chat web | 1. Đánh giá một câu trả lời, thêm bình luận; 2. mở lại; 3. xuất lịch sử | Feedback lưu theo message A; export chat đọc được và đúng hội thoại | — | không áp dụng | Trung bình |

### 4.3. Phân tích câu, dịch và mức JLPT

GrammarScreen mobile có phân tích/dịch đi kèm kết quả, chưa có UI dịch hai chiều riêng. Hai endpoint dịch/JLPT độc lập được kiểm tra ở mục API. `/analysis/jlpt-level` nhận text bằng query, không phải JSON string.

| Mã | Tiền điều kiện | Các bước thực hiện | Kết quả mong đợi | Web (✔/✘/không áp dụng) | Mobile (✔/✘/không áp dụng) | Ưu tiên |
| --- | --- | --- | --- | --- | --- | --- |
| BOTH-LANG-01 | A; F7; Grammar/grammar | 1. Phân tích câu F7; 2. xem nghĩa, từ vựng, mẫu, nguồn và mức; 3. chọn vi rồi en | Nghĩa giữ đúng chủ thể/thời; từ/vị trí khớp chuỗi gốc; kết quả có nhãn source/status; đổi ngôn ngữ không hiển thị lẫn kết quả cũ | — | — | Cao |
| BOTH-LANG-02 | A | 1. Gửi trắng, chỉ Latin và chỉ số; 2. gửi câu Nhật có khoảng trắng đầu | Trắng/không có tiếng Nhật bị chặn UI hoặc 422 grammar_japanese_required; vị trí từ của câu có khoảng trắng vẫn đúng | — | — | Cao |
| BOTH-LANG-03 | A; tắt Ollama hoặc tạo trễ AI | 1. Chạy phân tích rules; 2. chạy full; 3. so sánh nguồn, ai_status, timings_ms | Có phản hồi rules/partial được đánh dấu hoặc lỗi 503; không gọi dữ liệu fallback là AI đã xác minh; UI thoát loading | — | — | Cao |
| WEB-LANG-04 | A web | 1. Từ Grammar gửi báo sai bản dịch có nội dung; 2. xem export hoặc dữ liệu báo cáo; 3. thử vượt giới hạn qua API QA | Báo cáo gắn A; không tự sửa bản dịch của người khác; quá giới hạn 100 trả 429 | — | không áp dụng | Trung bình |
| BOTH-LANG-05 | A | 1. Phân tích một câu đơn và câu chứa mẫu khó có nguồn; 2. đối chiếu mức do nguồn/rules trả; 3. thử câu thiếu chứng cứ | Mức nếu có nằm N5–N1; unknown/partial được trình bày đúng; không đổi JLPT hồ sơ từ dự đoán độ khó | — | — | Cao |

### 4.4. Thư viện, trích xuất và cách ly RAG

Nguồn: library.py, library_service/library_extract, document_access và vector_db. Tài liệu system chỉ đọc với người dùng thường; personal chỉ chủ sở hữu sửa/xóa. Loại hợp lệ: vocabulary, kanji, grammar, conversation, lesson, culture, example.

| Mã | Tiền điều kiện | Các bước thực hiện | Kết quả mong đợi | Web (✔/✘/không áp dụng) | Mobile (✔/✘/không áp dụng) | Ưu tiên |
| --- | --- | --- | --- | --- | --- | --- |
| BOTH-LIB-01 | A; F2 | 1. Tạo personal QA-RAG-A với loại grammar, cấp và tag; 2. mở chi tiết; 3. sửa tiêu đề/nội dung; 4. tải lại | Tạo 201; scope personal, chủ A; bản sửa hiển thị và API đọc lại khớp, không sinh bản sao | — | — | Cao |
| BOTH-LIB-02 | A | 1. Lưu thiếu title/content; 2. gửi document_type lạ và JLPT N9 qua API; 3. gửi text 50.000/50.001 ký tự | Dữ liệu hợp lệ trong giới hạn lưu được; thiếu trường/loại/cấp/vượt giới hạn bị từ chối validation; không tạo tài liệu nửa chừng | — | — | Cao |
| BOTH-LIB-03 | A có tài liệu thuộc nhiều loại/cấp | 1. Lọc mine/system/all, tag, cấp, loại; 2. tìm title/content; 3. sắp xếp và đổi trang | Mọi dòng đúng bộ lọc; total khớp tập hợp; trang không lặp ID; tìm chuỗi không tồn tại có empty state | — | — | Cao |
| BOTH-LIB-04 | A; tài liệu system seed | 1. Mở system; 2. kiểm tra can_edit/can_delete; 3. ép PUT/DELETE bằng API | UI không cho sửa/xóa; API từ chối; GET nội dung system trước/sau giống nhau | — | — | Cao |
| BOTH-LIB-05 | A/B; F2 | 1. B GET/PUT/DELETE document_id A; 2. tìm token A bằng title/content/semantic; 3. xem categories/stats | Không lộ tài liệu/token/metadata A; không sửa/xóa được; tổng số/tag của B chỉ tính system+B | — | — | Cao |
| BOTH-LIB-06 | A/B; index có F2 | 1. A semantic search token A rồi hỏi chat nội dung đó; 2. B hỏi cùng câu; 3. xem sources của cả hai | A truy xuất được khi index sẵn sàng; B không thấy token/nội dung/ID riêng A trong answer hoặc sources; thiếu index phải Chặn bước chứng minh retrieval, vẫn thử quyền SQL | — | — | Cao |
| BOTH-LIB-07 | A; URL công khai F8 | 1. Fetch URL ở chế độ full rồi selected; 2. xem preview; 3. lưu; 4. đọc lại | Có nội dung trích xuất có nghĩa; preview chưa tự tạo tài liệu; lưu chỉ tạo một personal A với nội dung đã duyệt | — | — | Cao |
| BOTH-LIB-08 | A | 1. Fetch http://127.0.0.1 và địa chỉ LAN/private; 2. thử scheme file:; 3. redirect công khai tới private qua fixture QA | Bị chặn, không đọc nội dung nội bộ; lỗi có mã library_url_*; không hiện HTML/script nội bộ | — | — | Cao |
| BOTH-LIB-09 | A; F5 | 1. Parse/upload file hợp lệ được UI hỗ trợ; 2. thử file 0 byte/giả loại; 3. thử 10 MiB và +1 | Đúng loại/dữ liệu có preview hoặc tạo 201; rỗng/sai loại/vượt giới hạn bị từ chối, không treo hoặc tạo bản ghi rỗng; 10 MiB hợp lệ chỉ được nhận nếu nội dung/loại hợp lệ | — | — | Cao |
| BOTH-LIB-10 | A; URL timeout/404 hoặc trang >2 MiB | 1. Fetch từng URL fixture; 2. chờ; 3. sửa URL và thử lại | Kết thúc có lỗi kiểm soát trong deadline trích xuất, form còn dùng được; không lưu nội dung giả hoặc cắt im lặng | — | — | Cao |
| BOTH-LIB-11 | A có personal đã index | 1. Sửa token nội dung; 2. semantic search cũ/mới; 3. xóa tài liệu; 4. tìm lại | Index phản ánh bản sửa sau quy trình cập nhật; tài liệu xóa không còn trong search/RAG; không còn vector mồ côi lộ nội dung | — | — | Cao |
| BOTH-LIB-12 | A | 1. So GET categories/stats mine với danh sách mine; 2. tạo rồi xóa một tài liệu; 3. đọc lại | Số lượng tăng/giảm đúng 1 trong phạm vi tương ứng; B không đổi số personal; empty mine không lỗi chia 0 | — | — | Cao |

### 4.5. Quiz và flashcard

Phân biệt game.py cũ (import/parser và quiz mẫu) với `/flashcards` theo tài khoản. Mobile study cục bộ nằm trong AsyncStorage theo account; không tự đồng bộ quiz/local deck sang web. Flashcard cloud mới có Learn/Test/Stats. Không coi endpoint `/game/*` cũ là đã được bảo vệ JWT.

| Mã | Tiền điều kiện | Các bước thực hiện | Kết quả mong đợi | Web (✔/✘/không áp dụng) | Mobile (✔/✘/không áp dụng) | Ưu tiên |
| --- | --- | --- | --- | --- | --- | --- |
| BOTH-STUDY-01 | A; F3 | 1. Tạo quiz thủ công 2 câu và đặt tên; 2. làm đúng 1 sai 1; 3. xem tổng kết | Bộ chứa đúng 2 câu; điểm 1/2 hoặc 50%; review nêu đáp án đúng, không chấm theo vị trí đã đảo | — | — | Cao |
| BOTH-STUDY-02 | A | 1. Tạo quiz bỏ question, thiếu một lựa chọn, answer không thuộc lựa chọn; 2. sửa đủ rồi lưu | Không lưu bộ thiếu dữ liệu qua UI; sau sửa lưu đúng một bộ; nếu API cũ chấp nhận thiếu thì ghi khác biệt validation | — | — | Cao |
| BOTH-STUDY-03 | A; F4 | 1. Nhập quiz-valid.xlsx; 2. đối chiếu từng cột và số dòng; 3. chơi một câu | Question/option_a…d/correct_answer ánh xạ đúng; A/B/C/D, số hoặc nội dung đáp án được kiểm tra theo parser; không lẫn dấu tiếng Nhật | — | — | Cao |
| BOTH-STUDY-04 | A; F4/F5 | 1. Nhập missing-columns, invalid-rows, header-only và 0 byte; 2. nhập file đổi đuôi xlsx | Có lỗi chỉ cột/dòng khi có thông tin; không lưu một phần và không tạo bộ rỗng; parser game trả 400 khi không đọc được | — | — | Cao |
| MOB-STUDY-05 | A mobile; file XLSX đúng loại | 1. Chọn 5 MiB; 2. chọn 5 MiB+1; 3. nhập bộ 500 rồi 501 mục | Giới hạn file 5 MiB và 500 mục được áp dụng; vượt giới hạn không gửi/lưu; đúng giới hạn chỉ thành công nếu nội dung hợp lệ | không áp dụng | — | Trung bình |
| WEB-STUDY-06 | A web; proxy giới hạn tải thử | 1. Upload file lớn dần qua QuizUpload và API game; 2. theo dõi RAM/thời gian; 3. hủy | Ghi giới hạn thực tế và thời gian; không giả định server có chặn 5 MiB như mobile; treo/OOM/không thể hủy là lỗi cần báo | — | không áp dụng | Trung bình |
| BOTH-STUDY-07 | A; cloud flashcard | 1. Tạo bộ 2 thẻ F3; 2. sửa mặt sau; 3. đảo thứ tự, gắn sao; 4. tải lại | Deck/card thuộc A; thứ tự/nội dung/star giữ đúng; không mất thẻ khi sửa một thẻ | — | — | Cao |
| BOTH-STUDY-08 | A | 1. Tạo thẻ thiếu front/back; 2. nhập flashcard-valid.xlsx/csv; 3. nhập thiếu cột/rỗng | Không tạo thẻ thiếu mặt; file đúng giữ đủ thẻ; file sai có lỗi và không thay bộ cũ; phân biệt preview với commit | — | — | Cao |
| BOTH-STUDY-09 | A có deck cloud | 1. Mở Flip, lật, trước/sau; 2. phát cách đọc trên thiết bị hỗ trợ; 3. học Learn, đánh giá nhớ/chưa nhớ | Hai mặt tương ứng cùng card; trước/sau không vượt mảng; queue/review cập nhật qua API; không tự tạo lượt chỉ do lật | — | — | Cao |
| BOTH-STUDY-10 | A; deck 2 thẻ | 1. Tạo Test; 2. trả lời đúng một câu; 3. submit; 4. mở Stats và submit lại cùng bài | Kết quả nhất quán server; thống kê không nhân đôi khi submit lại; không cho đọc bài assessment của B | — | — | Cao |
| BOTH-STUDY-11 | A/B; deck A | 1. B đọc/sửa/xóa/export deck A bằng ID; 2. A duplicate/export deck mình | B bị từ chối/404; bản duplicate thuộc A có nội dung đúng; file export đọc được và không chứa token | — | — | Cao |
| BOTH-STUDY-12 | A có bộ local cũ | 1. Mở đề nghị transfer; 2. hủy; 3. xác nhận; 4. thử lại cùng transfer | Hủy giữ local và không tạo cloud; chuyển theo xác nhận, không tự xóa dữ liệu chưa chuyển; không tạo duplicate khi retry cùng khóa | — | — | Cao |
| MOB-STUDY-13 | A mobile; bộ local | 1. Rename/duplicate/delete một quiz local; 2. force-close/mở lại; 3. logout/login B | Bộ của A được lưu theo account; B không thấy; duplicate có ID khác; xóa đúng bộ | không áp dụng | — | Trung bình |
| MOB-STUDY-14 | A mobile; storage QA | 1. Đạt 100 bộ hoặc 1536 KiB serialized; 2. thêm bộ; 3. mô phỏng storage hỏng/không ghi được | Báo quá giới hạn/lỗi lưu; không báo thành công giả; dữ liệu cũ không bị ghi đè khi read-only/corrupt | không áp dụng | — | Trung bình |
| BOTH-STUDY-15 | A; đang import | 1. Hủy picker; 2. bắt đầu upload rồi rời màn hình; 3. quay lại | Hủy không tạo bộ; response đến muộn không ghi vào form/tài khoản khác; UI hoạt động bình thường | — | — | Trung bình |

### 4.6. Kanji, từ vựng, nhận dạng và luyện viết

Phạm vi CNN lấy từ `/kanji/model-info`, nét tham chiếu từ supported/strokes, chấm đích web từ `/kanji-writing/*` là ba tập khác nhau. Mobile KanjiWritingScreen đang dùng nhận dạng và số nét, chưa gọi backend chấm nét chi tiết và chưa gửi correction.

| Mã | Tiền điều kiện | Các bước thực hiện | Kết quả mong đợi | Web (✔/✘/không áp dụng) | Mobile (✔/✘/không áp dụng) | Ưu tiên |
| --- | --- | --- | --- | --- | --- | --- |
| BOTH-KANJI-01 | A; dữ liệu seed | 1. Lọc lần lượt N5/N4/N3; 2. tìm chữ, âm đọc, số nét/thành phần nếu UI có; 3. mở chữ cuối trang | Tất cả dòng đúng dữ liệu API và filter; detail không nhầm ký tự; không suy coverage CNN từ số chữ dictionary | — | — | Cao |
| BOTH-KANJI-02 | A | 1. Tìm chữ không tồn tại; 2. mở ID/character không hợp lệ; 3. mất mạng khi tải detail | Empty/404 hoặc lỗi có nút thử lại; không hiện thông tin của chữ đã mở trước như của chữ mới | — | — | Cao |
| BOTH-KANJI-03 | A; chữ có KanjiVG | 1. Xem nghĩa, onyomi/kunyomi/ví dụ; 2. chạy/dừng animation; 3. xem nguồn/license | Thứ tự/đếm nét khớp dữ liệu; hiển thị ghi công; chữ không có nét báo thiếu, không dùng nét của chữ khác | — | — | Cao |
| BOTH-KANJI-04 | A; có quiz Kanji | 1. Chọn cấp; 2. làm quiz nghĩa/âm đọc/chữ; 3. làm đúng/sai; 4. xem kết thúc | Câu hỏi và đáp án thuộc phạm vi được trả; tổng đúng/sai khớp thao tác; thiếu kho có thông báo thay vì lặp câu giả | — | — | Cao |
| BOTH-KANJI-05 | A | 1. Web vào /kanji?mode=study hoặc mobile mở chi tiết chữ; 2. đánh dấu đã ôn; 3. tải lại; 4. kiểm tra API tiến độ | Chỉ bấm xác nhận mới ghi tiến độ; mở chi tiết không tự đánh dấu; giữ theo A/character, không đổi B; retry không tạo trùng | — | — | Cao |
| WEB-KANJI-06 | A web | 1. Mở ghép cặp Kanji rồi từ vựng; 2. chọn một cặp sai và toàn bộ cặp đúng | Sai không tính điểm đúng; mỗi cặp đúng ghép được một lần; kết thúc không còn ô treo | — | không áp dụng | Cao |
| BOTH-KANJI-07 | A; model-info và F6 | 1. Với mỗi N5, N4, N3 chọn ≥3 chữ thực có trong model; 2. vẽ 3 mẫu/chữ; 3. lưu top-1/top-5/confidence/thời gian | Kết quả có đúng nhãn/model metadata, confidence 0..1; tính accuracy theo từng cấp, không coi confidence là accuracy. Cấp không có nhãn phải ghi Chặn phần đo cấp đó và thử ca ngoài coverage bên dưới | — | — | Cao |
| BOTH-KANJI-08 | A; F6 | 1. Vẽ từng cặp 日/目, 土/士, 未/末, 持/待: mỗi chữ 3 mẫu; 2. ghi top-1/top-5 không kèm đáp án gợi ý | Không lấy target làm bằng chứng CNN đúng; báo bảng nhầm lẫn từng cặp; so chuẩn QA đã thống nhất, không tự tuyên bố đạt accuracy khi chưa có ngưỡng | — | — | Cao |
| BOTH-KANJI-09 | A; model-info | 1. Chọn chữ N3 ngoài supported_kanji (hoặc ký tự ngoài tập); 2. mở luyện theo đích; 3. thử lookup tự do | Theo đích báo không hỗ trợ; lookup cảnh báo có thể ra chữ khác trong tập; không khẳng định model nhận được mọi chữ N3 | — | — | Cao |
| BOTH-KANJI-10 | A | 1. Nhận dạng canvas trắng; 2. vẽ một chấm, nhiều nét ngẫu nhiên; 3. qua API gửi image_data sai/base64 hỏng | UI trắng bị chặn; dữ liệu hỏng không làm sập server; success=false/low_confidence hoặc validation rõ; không hiện chữ chắc chắn cho canvas rỗng | — | — | Cao |
| BOTH-KANJI-11 | A; proxy trễ | 1. Vẽ rồi nhận dạng; 2. xóa/đổi đích/rời màn khi request đang chạy; 3. cho response cũ về | Không ghi dự đoán cũ lên canvas/đích mới; loading kết thúc; timeout model không làm mất quyền điều hướng | — | — | Cao |
| WEB-KANJI-12 | A web; nhận dạng sai có dự đoán | 1. Chọn nhãn đúng rồi gửi correction; 2. kiểm tra phản hồi và mẫu QA được lưu; 3. thử nhãn rỗng qua API | Correction hợp lệ lưu được bằng endpoint; thiếu nhãn bị validation; không nói model đã tự học lại ngay | — | không áp dụng | Cao |
| WEB-KANJI-13 | A web; chữ có template | 1. Vẽ đúng mẫu và gọi evaluate final=false; 2. ghi số attempt; 3. nộp final=true với UUID; 4. nộp lại cùng UUID | Preview không lưu; final lưu một attempt; retry cùng nội dung không tăng số attempt; cùng UUID khác nét trả 409 | — | không áp dụng | Cao |
| WEB-KANJI-14 | A web; template/rules | 1. Chọn practice/test và từng strictness hiển thị; 2. đảo thứ tự/hướng nét hoặc thiếu một nét; 3. xem feedback | Mode/strictness gửi đúng; feedback và passed dựa rules/version thực tế, không chỉ số nét; nét suy biến hoặc quá 40 nét/20.000 điểm bị 422 qua API | — | không áp dụng | Cao |
| WEB-KANJI-15 | A web; attempt đã lưu | 1. Gửi report khi chưa consent; 2. xác nhận gửi với report_id; 3. gửi lại; 4. B lấy attempt/report A | Thiếu consent trả 422; đúng lưu một report; retry không nhân đôi; B không đọc được nét A | — | không áp dụng | Cao |
| WEB-KANJI-16 | A web; một chữ | 1. Lưu ghi chú nghĩa/Hán Việt/mẹo nhớ; 2. tải lại; 3. B mở cùng chữ; 4. xuất A | Ghi chú thuộc A, không thay dictionary toàn cục; B không thấy; export A có ghi chú | — | không áp dụng | Trung bình |

### 4.7. Học và luyện ngữ pháp

Nguồn grammar_lessons.py, grammar_practice.py và GrammarScreen/GrammarPractice. Bốn dạng: fill_blank, reorder, true_false, conjugation; bank/ai/mixed có thể thiếu dữ liệu, không hứa đủ mọi tổ hợp.

| Mã | Tiền điều kiện | Các bước thực hiện | Kết quả mong đợi | Web (✔/✘/không áp dụng) | Mobile (✔/✘/không áp dụng) | Ưu tiên |
| --- | --- | --- | --- | --- | --- | --- |
| BOTH-GRAM-01 | A; seed ngữ pháp | 1. Lọc N5 rồi N3; 2. phân trang; 3. mở bài, đánh dấu tiến độ; 4. mở lại | Cấp/bài khớp API; tiến độ lưu theo A; next không trỏ bài không tồn tại | — | — | Cao |
| BOTH-GRAM-02 | A | 1. Mở bài ID không có; 2. tắt mạng khi lưu tiến độ; 3. có mạng đọc lại | 404/empty rõ; không báo lưu thành công khi lỗi; GET quyết định trạng thái đã lưu | — | — | Cao |
| BOTH-GRAM-03 | A; bank có đủ dữ liệu | 1. Tạo phiên gồm cả 4 dạng; 2. trả lời đúng/sai mỗi dạng; 3. hoàn thành | Kiểu input đúng dạng; đáp án/xếp từ/boolean được chấm đúng server; total và score khớp số câu thực cấp | — | — | Cao |
| BOTH-GRAM-04 | A; dữ liệu thiếu ở cấp chọn | 1. Yêu cầu nhiều câu hơn available; 2. đọc selection_report và fallback | Nêu requested/available/shortfall hoặc fallback; không lặp câu giả để đủ số; UI nêu cấp thực tế | — | — | Cao |
| BOTH-GRAM-05 | A; AI sẵn sàng | 1. Generate một bộ; 2. mở danh sách bộ; 3. rename/resume/delete bộ QA | Có số saved/rejected/limited rõ; chỉ lưu câu vượt validation; bộ thuộc A, resume đúng phiên | — | — | Cao |
| BOTH-GRAM-06 | A; ngắt AI/đạt hạn mức giờ | 1. Tạo mode ai/mixed; 2. chờ hết deadline; 3. kiểm tra response và số câu lưu | Timeout/limited có mã hoặc fallback_to_bank; không nhân đôi câu khi thử lại; UI không báo tạo đủ khi saved ít hơn requested | — | — | Cao |
| BOTH-GRAM-07 | A/B; personal F2 | 1. A tạo câu từ tài liệu A; 2. B gọi from-library cùng document_id | A có kết quả/report phù hợp; B không truy xuất được tài liệu hoặc câu sinh từ nội dung A | — | — | Cao |
| BOTH-GRAM-08 | A có phiên dở | 1. Trả lời một câu; 2. rời rồi resume; 3. gửi lại câu/finish; 4. mở Stats | Resume giữ đáp án đã gửi; chấm/tổng kết không nhân đôi lượt; B không mở được session A | — | — | Cao |

### 4.8. Luyện nghe và video trên web

ListeningLessons/ListeningPlayer chỉ có route riêng trên web. Audio hằng ngày/placement mobile được thử ở DAILY/PLACE và MOB.

| Mã | Tiền điều kiện | Các bước thực hiện | Kết quả mong đợi | Web (✔/✘/không áp dụng) | Mobile (✔/✘/không áp dụng) | Ưu tiên |
| --- | --- | --- | --- | --- | --- | --- |
| WEB-LISTEN-01 | A; F8 | 1. Vào /listening; 2. lọc cấp; 3. mở bài và phát/tạm dừng/tua | Đúng bài/cấp; audio phát được, tiến độ phát thay đổi; các đoạn Nhật/Việt khớp bài | — | không áp dụng | Cao |
| WEB-LISTEN-02 | A; bài có exercises | 1. Làm đúng/sai; 2. nộp; 3. xem history; 4. gửi exercises_version cũ qua API | Attempt lưu, điểm đúng đáp án server; phiên bản sai trả 409 listening_exercises_changed, không lưu kết quả sai | — | không áp dụng | Cao |
| WEB-LISTEN-03 | A; personal Library | 1. Tạo draft bài nghe từ tài liệu; 2. sửa đoạn ja/vi; 3. lưu; 4. tải lại | Preview chưa tạo bài; save tạo 201 với đoạn đã duyệt; B không dùng document A để tạo bài | — | không áp dụng | Cao |
| WEB-LISTEN-04 | A; VOICEVOX dừng hoặc thiếu file audio | 1. Mở/phát bài thiếu âm; 2. thử lại khi dịch vụ có | 404/503 theo điều kiện; có lỗi nghe rõ và không quay vô hạn; không dùng WAV giả | — | không áp dụng | Cao |
| WEB-LISTEN-05 | A; video hợp lệ và phụ đề mẫu | 1. Parse URL YouTube; 2. tạo bài với phụ đề; 3. phát và làm bài | Nhận đúng video; phụ đề parse đúng; tạo bài 201; player/đáp án gắn đúng bài | — | không áp dụng | Trung bình |
| WEB-LISTEN-06 | A | 1. Nhập URL video sai/không hỗ trợ, phụ đề rỗng/lỗi; 2. API audio với Range hợp lệ và sai | Video/subtitle sai trả 422; range hợp lệ trả 206 và bytes đúng; range sai trả 416; UI không trắng trang | — | không áp dụng | Trung bình |

### 4.9. Hằng ngày, điểm và cửa hàng

Nguồn daily.py/rewards.py. Ngày theo server APP_TIMEZONE; kho câu có thể fallback/shortfall. Giới hạn/giá/số câu lấy từ response, không gán hằng số tưởng tượng.

| Mã | Tiền điều kiện | Các bước thực hiện | Kết quả mong đợi | Web (✔/✘/không áp dụng) | Mobile (✔/✘/không áp dụng) | Ưu tiên |
| --- | --- | --- | --- | --- | --- | --- |
| BOTH-DAILY-01 | A; seed đủ | 1. Mở Hằng ngày; 2. bắt đầu; 3. trả lời mọi item; 4. hoàn thành | Ngày/task_id đúng server; tổng câu theo thực cấp; correct_count khớp; nhận đúng points_awarded và số dư tăng đúng giao dịch | — | — | Cao |
| BOTH-DAILY-02 | A; đang làm task | 1. Gửi một đáp án hai lần; 2. rời/mở lại; 3. hoàn thành hai lần | Đáp án không tạo thêm điểm; tiếp tục đúng mục chưa làm; complete không phát thưởng lần hai | — | — | Cao |
| BOTH-DAILY-03 | A; có item listening | 1. Phát audio; 2. tạm dừng, nghe lại, trả lời; 3. mô phỏng audio 404 | Audio dùng xác thực; câu nghe chấm được; thiếu audio có thông báo, không giả vờ đã phát | — | — | Cao |
| BOTH-DAILY-04 | A; có lịch sử nhiệm vụ | 1. Xem lịch/ngày cũ; 2. về task hôm nay; 3. qua ranh giới ngày QA theo server | Ngày cũ không ghi vào task mới; khi refresh/foreground nhận đúng ngày; streak tăng/mất theo dữ liệu server, không theo đồng hồ điện thoại | — | — | Cao |
| BOTH-DAILY-05 | A; số dư ghi trước | 1. Mở shop; 2. preview; 3. mua món đủ điểm; 4. equip; 5. mở lại | Preview không trừ điểm; mua trừ đúng giá một lần; món owned và equip giữ sau reload, không cần cờ unlock dev | — | — | Cao |
| BOTH-DAILY-06 | A thiếu điểm | 1. Mua món đắt hơn số dư; 2. thử mua lại món đã sở hữu; 3. equip item chưa có qua API | Không âm điểm; không trừ hai lần; chưa sở hữu bị từ chối theo mã rewards, UI báo đúng | — | — | Cao |
| MOB-DAILY-07 | A mobile; shop có mục không có asset/palette | 1. Mở item đó; 2. thử equip/preview; 3. quay về item hỗ trợ | Có nhãn chưa hỗ trợ/không cho thao tác sai; không crash vì asset thiếu; item hỗ trợ hiển thị được | không áp dụng | — | Trung bình |
| BOTH-DAILY-08 | A; hai client cùng phiên | 1. Mua cùng item gần đồng thời từ web/mobile; 2. GET wallet/transactions | Sở hữu duy nhất; giao dịch và số dư nhất quán; không nhân đôi phí/phần thưởng | — | — | Cao |

### 4.10. Nhắc học và thông báo

Nguồn reminders/notifications/push.py và LocalReminderProvider. Web Push khác thông báo cục bộ Expo; chưa có native remote push.

| Mã | Tiền điều kiện | Các bước thực hiện | Kết quả mong đợi | Web (✔/✘/không áp dụng) | Mobile (✔/✘/không áp dụng) | Ưu tiên |
| --- | --- | --- | --- | --- | --- | --- |
| BOTH-REM-01 | A | 1. Mở reminder-settings; 2. đặt giờ, ngày, timezone, quiet hours và loại; 3. lưu, mở lại | GET settings khớp; ngày/giờ/timezone hợp lệ; không tự bật quyền hệ điều hành chỉ do mở màn | — | — | Cao |
| BOTH-REM-02 | A | 1. Thử giờ sai, timezone không tồn tại, max/day ngoài schema qua API; 2. hủy form UI | API validation từ chối, cấu hình cũ giữ nguyên; hủy không gửi bản lưu | — | — | Cao |
| BOTH-REM-03 | A có notification | 1. Xem unread-count; 2. đọc một; 3. read-all; 4. xóa một | Unread giảm đúng, read-all về 0; xóa đúng ID A; B không đọc/xóa notification A | — | — | Cao |
| WEB-REM-04 | A web; VAPID và origin bảo mật | 1. Cho phép browser notification; 2. subscribe; 3. gửi push test; 4. unsubscribe | Push test tới đúng subscription; hủy không còn đăng ký; không coi thông báo trong app là bằng chứng Web Push hoạt động | — | không áp dụng | Cao |
| WEB-REM-05 | A web | 1. Từ chối notification; 2. thử bật lại bằng UI; 3. thử khi VAPID thiếu | Có hướng dẫn quyền/cấu hình, không báo đã đăng ký thành công; reminder server vẫn lưu được theo thiết kế | — | không áp dụng | Trung bình |
| MOB-REM-06 | A mobile; lần cài mới | 1. Mở app không bật nhắc; 2. vào cài đặt chọn cho phép thiết bị; 3. cấp quyền và lưu | Không tự hỏi permission lúc khởi động; chỉ tạo lịch sau opt-in; lịch hôm nay +6 ngày theo timezone đã lưu | không áp dụng | — | Cao |
| MOB-REM-07 | A mobile | 1. Từ chối quyền hoặc chặn channel Android; 2. bật nhắc; 3. mở system settings cấp lại; 4. quay lại | Hướng dẫn đúng trạng thái; không báo lịch hoạt động khi bị chặn; sau cấp lại đồng bộ lịch, không nhân đôi | không áp dụng | — | Cao |
| MOB-REM-08 | A mobile; có lịch | 1. Đặt quiet hours/snooze/ngày nghỉ; 2. để hai loại cùng giờ; 3. hoàn thành task; 4. logout | Không đặt trong thời gian cấm; trùng giờ giữ nhắc nhiệm vụ; hoàn thành hủy nhắc hôm đó; logout hủy lịch tài khoản | không áp dụng | — | Cao |
| MOB-REM-09 | A mobile; nhắc tới hạn | 1. Nhận khi foreground; 2. nhận khi background/khóa; 3. chạm thông báo | Foreground có thẻ gọn; chạm tới Hằng ngày của đúng phiên; mở lại không lập lại lượt đã tới hạn; ghi thời gian thực tế theo OS | không áp dụng | — | Trung bình |

### 4.11. Kiểm tra đầu vào

Nguồn placement.py, PlacementGate, PlacementScreen. Cần nguồn dữ liệu placement sẵn sàng; nếu setup báo thiếu thì Chặn, không coi kết quả seed mẫu là mức JLPT được chứng nhận.

| Mã | Tiền điều kiện | Các bước thực hiện | Kết quả mong đợi | Web (✔/✘/không áp dụng) | Mobile (✔/✘/không áp dụng) | Ưu tiên |
| --- | --- | --- | --- | --- | --- | --- |
| BOTH-PLACE-01 | A mới | 1. Nhận lời mời placement; 2. bỏ qua nếu có; 3. mở lại từ hồ sơ; 4. chọn một trong hai chế độ UI | Bỏ qua đi theo hành vi gate, không tự xác nhận mức; status/levels khớp API; chọn mode tạo một attempt thuộc A | — | — | Cao |
| BOTH-PLACE-02 | A; đề đọc/nghe có dữ liệu | 1. Trả lời từng dạng câu, phát audio có xác thực; 2. submit đủ; 3. xem result; 4. kiểm tra hồ sơ trước confirm | Result khớp attempt và chấm server; hồ sơ chưa đổi trước confirm; media không lộ cho B | — | — | Cao |
| BOTH-PLACE-03 | A có attempt dở | 1. Trả lời vài câu; 2. force-close/refresh; 3. resume; 4. đổi nền rồi quay lại | Đồng bộ đáp án và thời hạn server; không khởi tạo bài mới tự động; mobile chỉ tiến tới theo controller | — | — | Cao |
| BOTH-PLACE-04 | A có result hợp lệ | 1. Confirm; 2. GET /auth/me; 3. confirm lại; 4. thử result cũ | Cấp hồ sơ chỉ cập nhật từ kết quả confirm hợp lệ; thao tác lặp không phá trạng thái; stale result bị 409 | — | — | Cao |
| BOTH-PLACE-05 | A/B | 1. B đọc/answer/media attempt A; 2. A submit thiếu câu; 3. abandon bài dở | B bị từ chối/404; submit thiếu trả 409 placement_incomplete; abandon đóng đúng attempt, không ghi cấp mới | — | — | Cao |

### 4.12. Minigame

Catalog web và shared-games có shiritori, falling, cipher, memory, battle, workshop, wordsearch, ninja, missing. Chạy từng game khả dụng trong cấp chọn; ghi biến thể mỗi game, không coi một game đại diện cho tất cả.

| Mã | Tiền điều kiện | Các bước thực hiện | Kết quả mong đợi | Web (✔/✘/không áp dụng) | Mobile (✔/✘/không áp dụng) | Ưu tiên |
| --- | --- | --- | --- | --- | --- | --- |
| BOTH-GAME-01 | A; có pool theo cấp | 1. Mở hub; 2. tìm tên, lọc nhóm/cấp; 3. mở từng game khả dụng; 4. hoàn thành một round | Danh mục/level theo availability; đúng engine; có tổng kết; dữ liệu/cách chấm đúng luật hiển thị của từng game | — | — | Cao |
| BOTH-GAME-02 | A; game đang chơi | 1. Chọn một đáp án/cặp/đường sai; 2. chọn đúng; 3. làm lại; 4. rời khi timer chạy | Điểm chỉ đổi theo luật; timer dừng sau kết thúc/rời; không có callback cộng điểm ở màn khác | — | — | Cao |
| BOTH-GAME-03 | A; level thiếu pool | 1. Chọn level/game không khả dụng; 2. mở route game lạ trực tiếp | Có trạng thái không khả dụng/route fallback; không tạo vòng chơi với mảng rỗng hoặc phát điểm | — | — | Cao |
| BOTH-GAME-04 | A; wallet trước round | 1. Tạo round receipt; 2. hoàn thành; 3. gửi finish hai lần; 4. thử receipt B; 5. đạt cap ngày | Mỗi receipt chỉ thưởng một lần; B không dùng receipt A; số coin không vượt cap và wallet chung daily | — | — | Cao |
| BOTH-GAME-05 | A; sự kiện học | 1. Chơi có câu sai; 2. gửi learning-event cùng event_id hai lần; 3. xem review | Không nhân đôi sự kiện; review chỉ thuộc A; điểm minigame không được dùng làm bằng chứng năng lực JLPT | — | — | Trung bình |

### 4.13. Phỏng vấn và tình huống công sở trên web

Nguồn internship.py và InternshipRoleplay. Có cảnh 3D, CV và hội thoại nhập văn bản; không đồng nhất với router voice chưa gắn.

| Mã | Tiền điều kiện | Các bước thực hiện | Kết quả mong đợi | Web (✔/✘/không áp dụng) | Mobile (✔/✘/không áp dụng) | Ưu tiên |
| --- | --- | --- | --- | --- | --- | --- |
| WEB-INTERN-01 | A | 1. Vào /interview; 2. xem industries/handbook/profile; 3. chọn ngành và bắt đầu phỏng vấn; 4. gửi câu trả lời | Session thuộc A, NPC/lượt đúng ngành, feedback/scores có cấu trúc; không chuyển lượt hai lần vì double click | — | không áp dụng | Cao |
| WEB-INTERN-02 | A; CV văn bản và file loại UI hỗ trợ | 1. Parse CV; 2. kiểm tra/sửa thông tin; 3. start-with-cv; 4. trả lời đến kết thúc | ParsedCV phản ánh nội dung; câu hỏi/feedback dùng đúng hồ sơ; kết thúc có điểm/kết quả và hồ sơ cập nhật | — | không áp dụng | Cao |
| WEB-INTERN-03 | A | 1. Tải CV rỗng/file sai; 2. gửi user_response trắng; 3. dùng session B; 4. tắt AI | Lỗi validation/quyền/dịch vụ rõ; không lộ CV B; không lưu phiên hoàn thành giả khi AI thất bại | — | không áp dụng | Cao |
| WEB-INTERN-04 | A có workplace scenario | 1. Bắt đầu scenario; 2. trả lời đúng/sai phép lịch sự; 3. mở lịch sử session; 4. tải lại | Lượt/feedback nhất quán; session khôi phục đúng; EXP/điểm kết thúc không nhân đôi do reload | — | không áp dụng | Cao |
| WEB-INTERN-05 | A; máy cấu hình thấp | 1. Mở cảnh 3D; 2. chuyển chất lượng theo UI nếu có; 3. resize rồi rời trang | Có thể thao tác hội thoại; canvas không che input; rời không giữ audio/timer/WebGL gây treo | — | không áp dụng | Trung bình |

### 4.14. Hồ sơ và phân tích tiến độ

Analytics web gọi `/learning/*`; mobile chưa có màn Analytics tổng hợp, kiểm tra Profile/GrammarProgress/flashcard stats ở phần tương ứng.

| Mã | Tiền điều kiện | Các bước thực hiện | Kết quả mong đợi | Web (✔/✘/không áp dụng) | Mobile (✔/✘/không áp dụng) | Ưu tiên |
| --- | --- | --- | --- | --- | --- | --- |
| WEB-PROG-01 | A web mới | 1. Mở /analytics lần lượt overview/roadmap/mastery/reports/goals; 2. chọn cấp/tuần/tháng | Không NaN/chia 0; thiếu dữ liệu có nhãn, không dựng điểm chính xác giả; report ghi partial/proxy/estimated khi cần | — | không áp dụng | Cao |
| WEB-PROG-02 | A web; đã có quiz grammar, kanji và daily | 1. Ghi số liệu API trước; 2. hoàn thành một hoạt động; 3. reload analytics; 4. so API | Chỉ chỉ số có nguồn dữ liệu thực thay đổi; correct/total/accuracy khớp các lượt server; local quiz không mặc nhiên thành dữ liệu server | — | không áp dụng | Cao |
| WEB-PROG-03 | A web | 1. Đặt weekly goals; 2. tải lại; 3. gửi số âm/giá trị vượt schema; 4. B đọc goals | Giá trị hợp lệ lưu theo A; không hợp lệ 422; B chỉ thấy mục tiêu B | — | không áp dụng | Cao |
| BOTH-PROG-04 | A | 1. Mở hồ sơ xem ngày tham gia/cấp/mục tiêu/điểm; 2. làm một bài grammar; 3. mở tiến độ grammar và stats thẻ | Hồ sơ khớp /auth/me và rewards; grammar stats khớp lượt luyện; stats thẻ chỉ tính review đã lưu | — | — | Cao |
| WEB-PROG-05 | A web; proxy lỗi /learning | 1. Mở reports; 2. trả 500 hoặc mất mạng; 3. retry khi phục hồi | Hiển thị lỗi và thử lại; không coi dữ liệu cũ của B là báo cáo A, không hiện 0 thay lỗi tải | — | không áp dụng | Trung bình |

### 4.15. Từ điển API và dữ liệu từ vựng

Không có route trang từ điển riêng trong App.tsx hoặc mobile/app. Các case này gọi API thật; UI tra kanji/chat ở nhóm KANJI/CHAT không thay thế hợp đồng dictionary.

| Mã | Tiền điều kiện | Các bước thực hiện | Kết quả mong đợi | Web (✔/✘/không áp dụng) | Mobile (✔/✘/không áp dụng) | Ưu tiên |
| --- | --- | --- | --- | --- | --- | --- |
| BOTH-DICT-01 | OpenJLPT đã nhập | 1. GET /api/dictionary?q=食べる; 2. lọc jlpt_level/pos; 3. GET /api/dictionary/{word_id}; 4. xem readings, meanings và examples | Tìm đúng từ, total/filter/phân trang nhất quán; detail giữ source/attribution; nghĩa EN fallback có nhãn thay vì tự coi là tiếng Việt | — | — | Cao |
| BOTH-DICT-02 | Từ điển có dữ liệu | 1. Tìm chuỗi không tồn tại; 2. GET word_id không có; 3. gửi q 101 ký tự, limit=101, offset=-1 hoặc pos chứa ký tự ngoài schema | Không có từ trả items rỗng; ID sai 404 dictionary_word_not_found; tham số vi phạm schema 422; không trả toàn bộ kho thay lỗi | — | — | Trung bình |
| BOTH-DICT-03 | A; chọn từ thiếu nghĩa Việt | 1. Không auth POST /api/dictionary/{id}/translation; 2. A gửi khi dịch AI từ đơn tắt; 3. nếu chủ động bật trong QA, thử thành công và lỗi AI | Không auth bị từ chối; khi tắt có trạng thái theo service, không bịa nghĩa; bản dịch tùy chọn có nhãn chưa duyệt, không ghi đè nghĩa Việt đã có; lỗi AI có thể thử lại | — | — | Trung bình |

## 5. Kiểm thử riêng cho web

Chạy trên từng browser trong ma trận; tất cả route ở mục 1.1 phải mở được khi đủ điều kiện auth/placement.

| Mã | Tiền điều kiện | Các bước thực hiện | Kết quả mong đợi | Web (✔/✘/không áp dụng) | Mobile (✔/✘/không áp dụng) | Ưu tiên |
| --- | --- | --- | --- | --- | --- | --- |
| WEB-UI-01 | A | 1. Mở chat/library/grammar/kanji/settings ở 320, 360, 768, 1366, 1920 px; 2. zoom 200% | Không tràn ngang toàn trang ngoài vùng có chủ đích; nút gửi/lưu vẫn thấy và bấm được; modal không vượt viewport | — | không áp dụng | Cao |
| WEB-UI-02 | Chưa đăng nhập | 1. Dán từng route riêng tư; 2. dùng Back; 3. reload | Mọi route riêng tư về /login; không nháy nội dung tài khoản trước; không gửi mutation riêng tư | — | không áp dụng | Cao |
| WEB-UI-03 | A | 1. Dán route có ID hợp lệ và ID sai; 2. Back/Forward; 3. hard reload /grammar/lessons/:lessonId và /chat/:id | ID hợp lệ mở đúng dữ liệu; ID sai báo lỗi hoặc điều hướng có kiểm soát; dev/deployment hỗ trợ SPA fallback, không trả trang trắng | — | không áp dụng | Cao |
| WEB-UI-04 | A | 1. Thử /, /games/kanji, /internship và route lạ; 2. ghi URL đích | Lần lượt tới /chat, /kanji?mode=study, /interview, /chat theo App.tsx, có tính đến PlacementGate | — | không áp dụng | Trung bình |
| WEB-UI-05 | A | 1. Đổi sáng/tối/theo hệ thống; 2. mở modal/menu/input/biểu đồ; 3. reload | Không chữ chìm/nền sai; chế độ giữ theo storage/thiết kế; nội dung Nhật/Việt đọc được | — | không áp dụng | Trung bình |
| WEB-UI-06 | A | 1. Dùng Tab/Shift+Tab/Enter/Escape qua form, dialog, menu; 2. đóng dialog | Focus thấy rõ, không kẹt; thao tác được bằng phím; dialog không để thao tác nhầm nền | — | không áp dụng | Trung bình |
| WEB-UI-07 | A; DevTools | 1. Slow network rồi offline giữa GET; 2. mô phỏng 401/422/500; 3. retry | Loading/error/empty phân biệt; lỗi không che nút khôi phục; lỗi auth theo session, không vòng redirect vô hạn | — | không áp dụng | Cao |
| WEB-UI-08 | A; hai tab | 1. Đăng xuất hoặc đổi account ở tab 1; 2. thao tác tab 2; 3. xem cache | Tab 2 không ghi tiếp dưới danh tính sai; request bị từ chối hoặc phiên đồng bộ; không hiện dữ liệu A trong B | — | không áp dụng | Cao |

## 6. Kiểm thử riêng cho mobile

Mỗi case chạy riêng Android/iPhone; lưu kết quả thiết bị, Expo Go hoặc build, OS và kiểu điều hướng. Không có luồng micro/camera trong app hiện tại; camera hệ thống quét QR không phải quyền camera do SenpaiAI xin.

| Mã | Tiền điều kiện | Các bước thực hiện | Kết quả mong đợi | Web (✔/✘/không áp dụng) | Mobile (✔/✘/không áp dụng) | Ưu tiên |
| --- | --- | --- | --- | --- | --- | --- |
| MOB-DEV-01 | Cài sạch, env hợp lệ | 1. Cài Expo Go tương thích hoặc dev build; 2. mở app lần đầu; 3. đăng ký/đăng nhập | Không crash; hiện kết nối/auth rõ; vào đủ 5 tab, không tự hỏi quyền micro/camera | không áp dụng | — | Cao |
| MOB-DEV-02 | Env trống/sai không kết thúc /api | 1. Khởi động Metro sạch; 2. mở app; 3. đọc panel; 4. sửa env đúng, restart | Có hướng dẫn cấu hình và URL hợp lệ; không crash lúc import, không âm thầm dùng localhost | không áp dụng | — | Cao |
| MOB-DEV-03 | A | 1. Đi đủ 5 tab; 2. từ Practice mở grammar/kanji/study/games; 3. từ Personal mở settings/shop/export; 4. mở thông báo | Đúng route trong root/tab stack, không tạo nhiều bản màn do double tap; không có link đến màn chưa triển khai | không áp dụng | — | Cao |
| MOB-DEV-04 | A; form đang sửa và canvas đang có nét | 1. Android Back/cử chỉ; 2. iPhone swipe-back; 3. quay lại | Theo stack đúng, không vào màn auth cũ; cảnh báo bỏ bài khi màn có thiết kế xác nhận; request muộn không cập nhật màn đã rời | không áp dụng | — | Cao |
| MOB-DEV-05 | A; bàn phím Việt/Nhật | 1. Focus ô cuối trong auth/chat/library/editor; 2. nhập nhiều dòng; 3. bấm gửi/lưu khi bàn phím mở | Ô nhập và nút hành động không bị che; chạm hoạt động lần đầu; tab ẩn/hiện không nhảy lỗi | không áp dụng | — | Cao |
| MOB-DEV-06 | A; bài dở/canvas | 1. Xoay dọc→ngang→dọc; 2. gửi tin hoặc tiếp tục bài | Không mất đáp án/nét ngoài hành vi reset có cảnh báo; vùng vẽ và tọa độ vẫn khớp; không crash | không áp dụng | — | Trung bình |
| MOB-DEV-07 | A; máy tai thỏ/Android edge-to-edge | 1. Mở chat, modal, detail và notification; 2. cuộn cuối với font lớn | Không nằm dưới status bar/home indicator; nút cuối bấm được; font Nhật không cắt dấu | không áp dụng | — | Trung bình |
| MOB-DEV-08 | A; canvas Kanji | 1. Vẽ bằng một ngón; 2. đặt ngón thứ hai/cancel; 3. thử cuộn trang rồi vẽ nét dài; 4. undo/clear | Nét liên tục đúng tọa độ; chạm thứ hai không sinh nét giả; cuộn không cướp nét; undo/clear đúng | không áp dụng | — | Cao |
| MOB-DEV-09 | A | 1. Tắt mạng khi đọc và khi POST; 2. bật lại; 3. dùng retry; 4. kiểm tra GET dữ liệu trước gửi lại | Có trạng thái offline; không mất token chỉ vì mạng lỗi; request không ghi nhân đôi; dữ liệu được đọc lại sau phục hồi | không áp dụng | — | Cao |
| MOB-DEV-10 | A; đang chờ AI/audio | 1. Chuyển nền 2 phút; 2. quay lại; 3. mở task/placement đang dở | Focus refresh đúng phiên; ngày/deadline lấy từ server; audio không phát nền ngoài cấu hình; không xuất hiện loading vĩnh viễn | không áp dụng | — | Cao |
| MOB-DEV-11 | A với refresh hợp lệ | 1. Force-stop/swipe kill; 2. mở lại; 3. lặp lại với access hết hạn; 4. lặp lại khi offline | Khôi phục qua secure storage và refresh khi hợp lệ; offline giữ credential và có retry; không vào dữ liệu riêng chưa xác minh | không áp dụng | — | Cao |
| MOB-DEV-12 | A/D | 1. Logout hoặc xóa D; 2. mở app; 3. login tài khoản khác; 4. xem lịch nhắc/local study/query cache | Không khôi phục phiên D; lịch D hủy; không rò cache/bộ local D sang account mới | không áp dụng | — | Cao |
| MOB-DEV-13 | A; ExportScreen/import file | 1. Chọn file bằng document picker; 2. hủy; 3. export/share rồi hủy Share; 4. thử lỗi quyền/nơi lưu nếu OS hỏi | Hủy không tạo file/bộ giả; share thành công mới báo theo khả năng OS; không đòi quyền storage rộng không cần thiết | không áp dụng | — | Trung bình |
| MOB-DEV-14 | A; Android/iPhone | 1. Mở nhắc học, từ chối rồi cấp notification; 2. từ chối/cấp Local Network trên iPhone; 3. kiểm tra permissions manifest | Thông báo/kết nối phản ánh quyền thực; không có chức năng xin micro/camera hoặc recording khi config microphonePermission=false; quyền storage chỉ thử nếu OS/module thực hỏi | không áp dụng | — | Cao |
| MOB-DEV-15 | A; screen reader và font 150–200% | 1. Bật TalkBack/VoiceOver; 2. đọc tên nút vẽ/quiz và lỗi form; 3. duyệt bàn phím | Tên nút có nghĩa, lỗi đọc được, nội dung chính không bị cắt khiến không thao tác được | không áp dụng | — | Trung bình |

## 7. Kiểm thử API

Web/mobile cùng backend, user và hợp đồng dữ liệu. Dùng `http://localhost:8000/api` làm base kiểm tra chuẩn; endpoint trong bảng dưới là đường dẫn **sau /api**, trừ /health. Phần lớn router có alias không /api trong main.py. Không cộng alias thành chức năng khác. Schema hiện chạy ở `/openapi.json` và `/docs` là nguồn kiểm chứng lần chạy; không chỉ dựa file router.

Các API riêng tư dùng `Authorization: Bearer <access_token>`; không đặt token trong ảnh/log. Audio có kiểm tra xác thực riêng ở handler. API content/game/recognition có handler công khai: kiểm tra chính sách riêng, không giả định mọi endpoint đều trả 401.

### 7.1. Endpoint chính và kết quả

Trong cột lỗi, “401 chung” áp dụng endpoint có dependency auth; 422 khi sai schema có ràng buộc. 500 là lỗi kỹ thuật cần ghi nhận/khôi phục, không phải mã đúng cho mọi input sai. Không ép một endpoint trả đủ 400/401/403/404/422/500 nếu code không có nhánh đó.

| Phương thức và path | Mục đích/thành công | Input lỗi và mã cần kiểm tra |
| --- | --- | --- |
| GET /health (ngoài base) | Liveness 200 | Không suy DB sẵn sàng từ healthy |
| POST /auth/register | JSON email/username/password → user 201 | 400 trùng; 422 schema; 500 DB lỗi |
| POST /auth/login | Trường email nhận email hoặc username; 200 token/session | 401 sai mật khẩu; 400 inactive; 422 thiếu trường |
| POST /auth/refresh, /auth/logout | JSON refresh_token; 200 token mới / 204 | Refresh sai/hết hạn/reuse bị từ chối; schema 422; kiểm tra revoke |
| GET, PUT /auth/me | Đọc/sửa user 200 | 401 chung; 400 tên trùng; 403 tự đổi cấp; 422 schema |
| GET /auth/me/export, /export/download, /export/report | JSON; download format=json/zip; report language=vi/en | 401; 422 format/language sai; 500 lỗi xây export; không lộ B |
| POST /auth/me/reset-progress; DELETE /auth/me | 200 reset; 204 xóa | 401; 500 phải rollback; chỉ D thử mutation phá hủy |
| POST /chat/message | message, conversation_id?, response_language → answer/id 200 | 401; 404 ID người khác; 409 mode; 422 schema; 503 generation |
| GET /chat/history, /chat/search | Lịch sử/tìm 200 | 401; kiểm tra limit/offset và cách ly A/B |
| GET/POST /chat/conversations; GET /{id}/messages | Trang hội thoại/tạo 201 và tin 200 | 401; 404 ID; 422 tham số |
| PATCH /chat/conversations/{id}; PUT /{id}/pin, /{id}/folder; DELETE /{id} | Rename/pin/move 200, xóa 204 | 401; 404 quyền/ID; 422 payload |
| GET/POST /chat/folders; PATCH/DELETE /chat/folders/{id}; PUT /chat/folders/order | Quản lý folder theo user | 401/404/422 theo ID/schema; không xóa chéo user |
| GET/PUT /chat/answers/{message_id}/feedback | Feedback cá nhân | 401/404/422; thử sửa feedback của B |
| POST /analysis/grammar | text, response_language, stage rules/full → 200 | 401; 422 không có Nhật; 503 phân tích lỗi; 500 bất ngờ |
| POST /analysis/grammar/report | Ghi báo cáo 201 | 401/422; 429 khi đạt 100 báo cáo |
| POST /analysis/translate | JSON text/source_lang/target_lang; ja→vi hoặc vi→ja, 200 | 401/422; code có nhánh 400 nhưng except tổng bọc thành 500 cho mã sai/cùng ngôn ngữ: ghi lỗi |
| POST /analysis/jlpt-level?text=... | Query text → predicted_jlpt_level 200 | 401; thiếu query 422; gửi JSON string đơn không đáp ứng hợp đồng |
| GET/POST /library/documents; GET/PUT/DELETE /documents/{id} | Đọc 200/tạo 201/sửa 200/xóa 204 | 401; system không sửa; personal người khác 404/quyền; 422 nội dung; 503 DB list |
| POST /library/search; GET /library/categories, /library/stats | Query/scope/tag/mode, chỉ dữ liệu được phép | 401/422; không lộ B qua totals/semantic |
| POST /library/fetch-url | URL công khai → preview | 401; URL/private/timeout/page lớn có mã library_*; không truy cập private |
| POST /library/parse-file, /library/upload | multipart file, preview / tạo 201 | 401; 10 MiB+1 bị chặn; 415 loại; 422 nội dung; kiểm tra mã library_* |
| POST /library/grammar-suggestions; GET /library/quiz | Gợi ý/bài tập học liệu | 401 nếu handler yêu cầu; không đưa personal B vào kết quả |
| GET /game/quiz, /game/flashcard; POST /quiz/create, /quiz/submit, /flashcard/create | API mẫu/legacy có trong code | Không có dependency JWT ở game.py; schema 422, chấm đối chiếu đáp án |
| POST /game/quiz/upload, /game/flashcard/import | multipart → questions/cards | 400 file/cột/dòng sai; 422 thiếu file; không có chặn 5 MiB server được xác nhận |
| GET/POST /flashcards; GET/PUT/DELETE /flashcards/{deck_id} | CRUD deck riêng; mã cụ thể theo handler | 401/404/422; không đọc/sửa deck B |
| POST /flashcards/import/preview, /transfer, /quick-create | Preview/chuyển local/tạo nhanh | 401/422; retry transfer không tạo trùng |
| GET /flashcards/queue, /stats, /sessions; POST /flashcards/reviews | Learn/Stats/phiên | 401/404/422; duplicate review không nhân đôi |
| POST /flashcards/assessments; GET/DELETE /assessments/{key}; POST /{key}/submit | Test server | 401/404/422; chấm server, thử key B và submit lại |
| GET /kanji/list, /kanji/{kanji_key}, /dictionary, /dictionary/{word_id}, /vocabulary | Tra cứu/filter/cấp/phân trang | Kiểm tra 404/422; một số content endpoint công khai, không đòi 401 giả |
| GET /kanji/quiz, /matching-grid, /word-matching-grid | Quiz/grid 200 | count/cấp biên; thiếu dữ liệu không tạo đáp án rỗng |
| GET /kanji/model-info, /supported, /{kanji}/strokes, /{kanji}/metadata, /{kanji}/handwriting-samples | Coverage/nét/reference | 404/422 theo chữ; không cố định classes_count |
| POST /kanji/recognize, /kanji/correction | Nhận dạng/lưu mẫu; công khai trong handler hiện tại | 400 image_data trống nếu qua schema; 422 schema; model thiếu có thể 200 success=false |
| GET/PUT /kanji-notes/{kanji}; GET /kanji-study/progress; PUT /kanji-study/progress/{character} | Ghi chú/đã học riêng | 401/404/422; không thay dữ liệu toàn cục |
| GET /kanji-writing/supported, /rules, /template/{kanji} | Template/rules chấm | Template không có 404; là tập riêng CNN |
| POST /kanji-writing/evaluate; GET /progress; GET/POST /reports | Preview/final và báo cáo | 401; 404 template/attempt; 409 khóa xung đột; 422 nét/consent; final=false không persist |
| GET /grammar-lessons, /next, /{lesson_id}; PUT /{lesson_id}/progress | Bài/tiến độ | 401 theo handler; 404 bài; 422 payload |
| GET /grammar-practice/patterns, /stats, /sets; POST /sessions; GET /sessions/{id} | Tạo/tiếp tục/lịch sử | 401/404/422; thiếu kho có selection_report |
| POST /grammar-practice/sessions/{id}/answer, /finish | Chấm/kết thúc | 401/404/422; kiểm tra lặp câu/finish và ownership |
| POST /grammar-practice/generate, /from-library; PUT/DELETE /sets/{set_id} | AI/bộ câu đã lưu | Giới hạn/deadline có report limited/error_code hoặc HTTP theo handler; không ép luôn là 500 |
| GET /daily/today, /history; POST /items/{item_id}/answer, /complete; GET /items/{item_id}/audio | Nhiệm vụ server | 401/404/422; retry và ngày mới; audio lỗi theo handler |
| GET /rewards/me, /transactions, /shop; POST /shop/purchase; PUT /equip | Wallet/shop | 401; lỗi đủ điểm/ownership theo detail.code; schema 422 |
| POST /rewards/dev/grant | Chỉ công cụ dev | ENABLE_DEV_REWARDS=false → 404; không có UI cấp điểm miễn phí cho người dùng thường |
| GET/PUT /reminders/settings; GET /suggested-time | Nhắc học server | 401/422; timezone/giờ phải hợp lệ |
| GET /notifications, /unread-count; POST /{id}/read, /read-all; DELETE /{id} | Inbox/unread | 401/404 quyền; count không âm |
| GET /push/vapid-public-key; POST/DELETE /subscribe; POST /test | Browser push | Thiếu VAPID/quyền/subscription có lỗi cụ thể; không dùng làm native remote push |
| GET /listening/lessons, /{id}, /{id}/exercises, /{id}/attempts; POST /{id}/attempts | Bài nghe/lượt làm | 401/404/422; 409 version bài đổi |
| GET /listening/lessons/{id}/audio | WAV có auth; 200/206 | 401/404; 416 Range; 503 TTS |
| POST /listening/lessons/from-library, /from-library/save, /listening/video/parse, /video/lessons | Tạo bài/draft/video | 401; 404 tài liệu; 422 đoạn/phụ đề; 502 draft AI sai |
| GET /placement/status, /levels, /profile/summary, /attempts; POST /attempts | Đầu vào | 401/422; thiếu nguồn ghi Chặn và lấy detail thật |
| GET /placement/attempts/{id}, /result, /media/{item_id}; POST /answers, /submit, /abandon, /confirm | Làm/confirm bài | 401/404; 409 incomplete/stale; 422 schema |
| GET /learning/overview, /roadmap, /mastery, /reports, /goals; PUT /goals | Phân tích thật web | 401/422; không dữ liệu dùng null/nhãn thay vì NaN |
| POST /minigames/learning-events; GET /review; GET /rewards; POST /rewards/rounds, /rounds/{receipt}/finish | Học/coin game | 401/404/422/khóa trùng theo handler; cap và ownership |
| GET /internship/profile, /industries, /handbook, /sessions, /sessions/{id}; POST /interview/start, /interview/start-with-cv, /workplace/start, /cv/parse-text, /cv/upload, /sessions/{id}/turn | Phỏng vấn web | 401/404/422 theo ID/payload; model lỗi không lưu kết thúc giả |

Path viết tắt trong cùng một ô kế thừa prefix đầu tiên của nhóm. Kiểm kê cụ thể không viết tắt nằm mục 7.3.

### 7.2. Kịch bản API dùng chung

### Ca API (thực thi trực tiếp, cột nền tảng ghi client tích hợp được kiểm chứng)

| Mã | Tiền điều kiện | Các bước thực hiện | Kết quả mong đợi | Web (✔/✘/không áp dụng) | Mobile (✔/✘/không áp dụng) | Ưu tiên |
| --- | --- | --- | --- | --- | --- | --- |
| API-01 | A; OpenAPI runtime | 1. Đọc /openapi.json; 2. đối chiếu từng operation mục 7.3; 3. gọi alias /api và không /api với cùng fixture ở nhóm có alias | Route đúng main.py; alias cùng auth/response/quyền; không coi route tồn tại trong file voice.py là đã hoạt động | — | — | Cao |
| API-02 | Mỗi endpoint có dependency auth | 1. Gọi thiếu Bearer; 2. token sai chữ ký; 3. token hết hạn; 4. token user đã xóa | Không có nội dung riêng; lỗi auth 401 hoặc mã dependency thực tế (ghi chênh lệch); client refresh/reauth đúng, không trả 200 dữ liệu | — | — | Cao |
| API-03 | A/B và các ID riêng | 1. Lấy ID chat/document/deck/session/report/attempt/notification A; 2. B thử đọc/sửa/xóa từng loại | Từ chối trước trả nội dung, 404 hoặc 403 theo chính sách; không thay dữ liệu A | — | — | Cao |
| API-04 | A; fixture hợp lệ từng schema | 1. Bỏ từng required field; 2. sai type; 3. enum sai; 4. min/max của trường có ràng buộc | 422 có vị trí lỗi cho schema bị vi phạm; không ghi bản ghi nửa chừng; không bắt buộc 422 cho trường không có constraint | — | — | Cao |
| API-05 | A; endpoint list/search có pagination | 1. Gọi limit=1 rồi max theo schema; 2. offset cuối; 3. offset âm, limit=0/vượt max | Trang hợp lệ không lặp/mất ID; biên rỗng trả cấu trúc ổn định; tham số vi phạm constraint trả 422 | — | — | Cao |
| API-06 | A | 1. POST /analysis/translate lần lượt ja→vi và vi→ja với F7; 2. giữ text, đổi source/target thành en hoặc cùng ja | Hai hướng đúng nghĩa/cặp lang; mã sai/cùng lang nên lỗi input 400, hiện code bọc 500: ghi Không đạt với response thực tế | — | — | Cao |
| API-07 | A | 1. POST /analysis/jlpt-level?text=私は学生です; 2. POST chỉ JSON string không query; 3. kiểm tra /auth/me | Query đúng trả predicted/user/is_appropriate; chỉ body trả 422; mức hồ sơ không tự thay | — | — | Cao |
| API-08 | DB QA snapshot; proxy fault | 1. Trong mỗi nhóm auth/library/AI, gây exception kiểm soát; 2. ghi 500/503; 3. phục hồi và đọc lại | UI không báo thành công; không lộ mật khẩu/DSN/stack; transaction không ghi một phần; request mới hoạt động | — | — | Cao |
| API-09 | Public content/game handlers | 1. Không token gọi /game/quiz và /kanji/model-info; 2. thử POST content trong DB QA bằng fixture tối thiểu; 3. ghi policy | Ghi đúng phạm vi public thực tế; nếu thao tác ghi cần quản trị nhưng code cho phép thì báo lỗ hổng, không bịa rằng JWT đang chặn | — | — | Cao |
| API-10 | Đủ fixture parser | 1. Multipart không có file; 2. file hỏng; 3. JSON ở endpoint multipart; 4. Content-Type không phù hợp | 422 thiếu file/schema hoặc 400/415 theo parser; không 200 rỗng; lưu status/detail thực tế | — | — | Cao |
| API-11 | A; endpoint có UUID/idempotency | 1. Gửi cùng review/round finish/writing attempt/assessment submit hai lần; 2. khóa giống nhưng nội dung khác; 3. đọc counters | Mỗi thao tác chỉ ghi theo hợp đồng một lần; conflict bị từ chối; không tăng điểm/attempt do retry | — | — | Cao |
| API-12 | A; dữ liệu Unicode/script thử | 1. Tạo title và chat có dấu nháy, %_, <script> và tiếng Nhật; 2. tìm và export; 3. mở HTML report | Unicode giữ nguyên; không thực thi script; tìm không trả dữ liệu B; HTML report escape nội dung và có header bảo vệ | — | — | Cao |

### 7.3. Kiểm kê operation đang đăng ký

Danh sách sau trích từ decorator của các router được main.py đăng ký; dùng để đánh dấu coverage operation theo lần chạy API-01. Chuẩn hóa prefix /api, bỏ alias trùng. Mỗi operation ít nhất chạy happy path khi có fixture, input biên theo schema và lỗi liên quan trong 7.1/7.2; ghi request/response vào sổ chạy riêng, không mặc nhiên đã Đạt.

<details>
<summary>analysis.py — 4 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| POST | `/api/analysis/grammar/report` | `report_translation` |
| POST | `/api/analysis/grammar` | `analyze_grammar` |
| POST | `/api/analysis/translate` | `translate_text` |
| POST | `/api/analysis/jlpt-level` | `predict_jlpt_level` |

</details>

<details>
<summary>auth.py — 11 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| POST | `/api/auth/refresh` | `refresh_session` |
| POST | `/api/auth/logout` | `logout_session` |
| POST | `/api/auth/register` | `register` |
| POST | `/api/auth/login` | `login` |
| GET | `/api/auth/me` | `get_current_user_info` |
| PUT | `/api/auth/me` | `update_current_user` |
| GET | `/api/auth/me/export/download` | `download_personal_data` |
| GET | `/api/auth/me/export/report` | `personal_learning_report` |
| GET | `/api/auth/me/export` | `export_user_data` |
| POST | `/api/auth/me/reset-progress` | `reset_user_progress` |
| DELETE | `/api/auth/me` | `delete_current_user` |

</details>

<details>
<summary>chat.py — 5 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| POST | `/api/chat/message` | `send_message` |
| GET | `/api/chat/history` | `get_chat_history` |
| DELETE | `/api/chat/history/{chat_id}` | `delete_chat_entry` |
| DELETE | `/api/chat/history` | `clear_chat_history` |
| GET | `/api/chat/search` | `search_chat_history` |

</details>

<details>
<summary>chat_conversations.py — 13 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| GET | `/api/chat/conversations` | `list_conversations` |
| POST | `/api/chat/conversations` | `create_conversation` |
| GET | `/api/chat/conversations/{conversation_id}` | `get_conversation` |
| GET | `/api/chat/conversations/{conversation_id}/messages` | `get_conversation_messages` |
| PATCH | `/api/chat/conversations/{conversation_id}` | `rename_conversation` |
| PUT | `/api/chat/conversations/{conversation_id}/pin` | `set_conversation_pin` |
| PUT | `/api/chat/conversations/{conversation_id}/folder` | `move_conversation` |
| DELETE | `/api/chat/conversations/{conversation_id}` | `delete_conversation` |
| GET | `/api/chat/folders` | `list_folders` |
| PUT | `/api/chat/folders/order` | `reorder_folders` |
| POST | `/api/chat/folders` | `create_folder` |
| PATCH | `/api/chat/folders/{folder_id}` | `rename_folder` |
| DELETE | `/api/chat/folders/{folder_id}` | `delete_folder` |

</details>

<details>
<summary>chat_feedback.py — 2 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| GET | `/api/chat/answers/{message_id}/feedback` | `get_feedback` |
| PUT | `/api/chat/answers/{message_id}/feedback` | `save_feedback` |

</details>

<details>
<summary>daily.py — 5 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| GET | `/api/daily/items/{item_id}/audio` | `item_audio` |
| GET | `/api/daily/today` | `get_today` |
| POST | `/api/daily/items/{item_id}/answer` | `answer_item` |
| POST | `/api/daily/complete` | `complete_today` |
| GET | `/api/daily/history` | `get_history` |

</details>

<details>
<summary>dictionary.py — 3 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| GET | `/api/dictionary` | `search_dictionary` |
| GET | `/api/dictionary/{word_id}` | `word_detail` |
| POST | `/api/dictionary/{word_id}/translation` | `request_translation` |

</details>

<details>
<summary>flashcards.py — 24 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| POST | `/api/flashcards/assessments` | `start_assessment` |
| GET | `/api/flashcards/assessments/{key}` | `get_assessment` |
| POST | `/api/flashcards/assessments/{key}/submit` | `finish_assessment` |
| DELETE | `/api/flashcards/assessments/{key}` | `abandon_assessment` |
| GET | `/api/flashcards/sessions` | `session_history` |
| GET | `/api/flashcards` | `list_decks` |
| POST | `/api/flashcards` | `create` |
| POST | `/api/flashcards/import/preview` | `preview` |
| POST | `/api/flashcards/transfer` | `transfer` |
| POST | `/api/flashcards/quick-create` | `quick_create` |
| GET | `/api/flashcards/queue` | `queue` |
| GET | `/api/flashcards/stats` | `statistics` |
| POST | `/api/flashcards/reviews` | `review` |
| GET | `/api/flashcards/{deck_id}` | `detail` |
| PUT | `/api/flashcards/{deck_id}` | `update` |
| DELETE | `/api/flashcards/{deck_id}` | `delete` |
| POST | `/api/flashcards/{deck_id}/duplicate` | `duplicate` |
| PUT | `/api/flashcards/{deck_id}/cards` | `bulk_cards` |
| POST | `/api/flashcards/{deck_id}/cards` | `add_card` |
| PUT | `/api/flashcards/{deck_id}/cards/reorder` | `reorder` |
| PUT | `/api/flashcards/{deck_id}/cards/{card_id}` | `edit_card` |
| DELETE | `/api/flashcards/{deck_id}/cards/{card_id}` | `remove_card` |
| PUT | `/api/flashcards/{deck_id}/cards/{card_id}/star` | `star` |
| GET | `/api/flashcards/{deck_id}/export` | `export` |

</details>

<details>
<summary>game.py — 7 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| GET | `/api/game/quiz` | `get_quiz` |
| POST | `/api/game/quiz/create` | `create_quiz` |
| POST | `/api/game/quiz/upload` | `upload_quiz_excel` |
| POST | `/api/game/quiz/submit` | `submit_answer` |
| GET | `/api/game/flashcard` | `get_flashcard` |
| POST | `/api/game/flashcard/create` | `create_flashcard` |
| POST | `/api/game/flashcard/import` | `import_flashcard_set` |

</details>

<details>
<summary>grammar_lessons.py — 4 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| GET | `/api/grammar-lessons` | `list_lessons` |
| GET | `/api/grammar-lessons/next` | `next_lesson` |
| GET | `/api/grammar-lessons/{lesson_id}` | `detail` |
| PUT | `/api/grammar-lessons/{lesson_id}/progress` | `mark` |

</details>

<details>
<summary>grammar_practice.py — 11 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| GET | `/api/grammar-practice/patterns` | `get_patterns` |
| POST | `/api/grammar-practice/sessions` | `create_session` |
| POST | `/api/grammar-practice/sessions/{session_id}/answer` | `answer_question` |
| POST | `/api/grammar-practice/sessions/{session_id}/finish` | `finish_session` |
| GET | `/api/grammar-practice/stats` | `get_stats` |
| POST | `/api/grammar-practice/generate` | `generate_questions` |
| POST | `/api/grammar-practice/from-library` | `generate_questions_from_library` |
| GET | `/api/grammar-practice/sessions/{session_id}` | `resume_session` |
| GET | `/api/grammar-practice/sets` | `list_generated_sets` |
| PUT | `/api/grammar-practice/sets/{set_id}` | `rename_generated_set` |
| DELETE | `/api/grammar-practice/sets/{set_id}` | `delete_generated_set` |

</details>

<details>
<summary>internship.py — 11 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| GET | `/api/internship/profile` | `get_user_internship_profile` |
| GET | `/api/internship/industries` | `get_industries` |
| GET | `/api/internship/handbook` | `get_handbook` |
| POST | `/api/internship/interview/start` | `start_interview` |
| POST | `/api/internship/cv/parse-text` | `parse_cv_text` |
| POST | `/api/internship/cv/upload` | `upload_and_parse_cv` |
| POST | `/api/internship/interview/start-with-cv` | `start_interview_with_cv` |
| POST | `/api/internship/workplace/start` | `start_workplace_scenario` |
| POST | `/api/internship/sessions/{session_id}/turn` | `answer_session_turn` |
| GET | `/api/internship/sessions/{session_id}` | `get_session_detail` |
| GET | `/api/internship/sessions` | `list_user_sessions` |

</details>

<details>
<summary>kanji.py — 19 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| GET | `/api/kanji/list` | `get_dictionary_kanji_list` |
| GET | `/api/kanji/lookup-filters` | `kanji_lookup_filters` |
| GET | `/api/kanji/quiz` | `get_dictionary_kanji_quiz` |
| GET | `/api/kanji/matching-grid` | `get_kanji_matching_grid` |
| GET | `/api/kanji/word-matching-grid` | `get_word_matching_grid` |
| GET | `/api/kanji/dictionary-status` | `get_kanji_dictionary_status` |
| GET | `/api/kanji/{kanji}/handwriting-samples` | `get_kanji_handwriting_samples` |
| GET | `/api/kanji` | `get_kanji_list` |
| POST | `/api/kanji/recognize` | `recognize_kanji` |
| POST | `/api/kanji/correction` | `save_kanji_correction` |
| GET | `/api/kanji/model-info` | `get_kanji_model_info` |
| GET | `/api/kanji/supported` | `get_supported_kanjivg` |
| GET | `/api/kanji/{kanji}/strokes` | `get_kanji_strokes` |
| GET | `/api/kanji/{kanji}/metadata` | `get_kanji_metadata` |
| GET | `/api/kanji/{kanji}/stroke-order` | `get_kanji_stroke_order` |
| GET | `/api/kanji/{kanji_key}` | `get_kanji` |
| POST | `/api/kanji` | `create_kanji` |
| GET | `/api/vocabulary` | `get_vocabulary_list` |
| POST | `/api/vocabulary` | `create_vocabulary` |

</details>

<details>
<summary>kanji_notes.py — 2 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| GET | `/api/kanji-notes/{kanji}` | `get_note` |
| PUT | `/api/kanji-notes/{kanji}` | `save_note` |

</details>

<details>
<summary>kanji_study.py — 2 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| GET | `/api/kanji-study/progress` | `progress` |
| PUT | `/api/kanji-study/progress/{character}` | `review` |

</details>

<details>
<summary>kanji_writing.py — 7 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| POST | `/api/kanji-writing/reports` | `report` |
| GET | `/api/kanji-writing/reports` | `reports` |
| GET | `/api/kanji-writing/supported` | `supported` |
| GET | `/api/kanji-writing/rules` | `rules` |
| GET | `/api/kanji-writing/progress` | `progress` |
| GET | `/api/kanji-writing/template/{kanji}` | `template` |
| POST | `/api/kanji-writing/evaluate` | `assess` |

</details>

<details>
<summary>learning.py — 6 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| GET | `/api/learning/overview` | `overview` |
| GET | `/api/learning/roadmap` | `roadmap` |
| GET | `/api/learning/mastery` | `mastery` |
| GET | `/api/learning/reports` | `reports` |
| GET | `/api/learning/goals` | `goals` |
| PUT | `/api/learning/goals` | `update_goals` |

</details>

<details>
<summary>library.py — 13 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| POST | `/api/library/grammar-suggestions` | `grammar_document_suggestions` |
| GET | `/api/library/quiz` | `get_library_quiz` |
| POST | `/api/library/fetch-url` | `fetch_document_url` |
| POST | `/api/library/parse-file` | `parse_document_file` |
| POST | `/api/library/upload` | `upload_document_file` |
| GET | `/api/library/documents` | `get_documents` |
| GET | `/api/library/documents/{document_id}` | `get_document` |
| POST | `/api/library/documents` | `create_document` |
| PUT | `/api/library/documents/{document_id}` | `update_document` |
| DELETE | `/api/library/documents/{document_id}` | `delete_document` |
| POST | `/api/library/search` | `search_documents` |
| GET | `/api/library/categories` | `get_document_categories` |
| GET | `/api/library/stats` | `get_library_stats` |

</details>

<details>
<summary>listening.py — 10 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| GET | `/api/listening/lessons/{lesson_id}/exercises` | `get_exercises` |
| POST | `/api/listening/lessons/{lesson_id}/attempts` | `submit_attempt` |
| GET | `/api/listening/lessons/{lesson_id}/attempts` | `list_attempts` |
| POST | `/api/listening/video/parse` | `parse_video_subtitles` |
| POST | `/api/listening/video/lessons` | `create_video_lesson` |
| GET | `/api/listening/lessons` | `list_lessons` |
| GET | `/api/listening/lessons/{lesson_id}` | `get_lesson` |
| GET | `/api/listening/lessons/{lesson_id}/audio` | `get_lesson_audio` |
| POST | `/api/listening/lessons/from-library` | `create_library_draft` |
| POST | `/api/listening/lessons/from-library/save` | `save_library_lesson` |

</details>

<details>
<summary>minigame_learning.py — 2 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| POST | `/api/minigames/learning-events` | `sync` |
| GET | `/api/minigames/review` | `review` |

</details>

<details>
<summary>minigame_rewards.py — 3 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| GET | `/api/minigames/rewards` | `overview` |
| POST | `/api/minigames/rewards/rounds` | `start` |
| POST | `/api/minigames/rewards/rounds/{receipt}/finish` | `finish` |

</details>

<details>
<summary>notifications.py — 6 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| GET | `/api/notifications` | `list_notifications` |
| GET | `/api/notifications/` | `list_notifications` |
| GET | `/api/notifications/unread-count` | `unread_count` |
| POST | `/api/notifications/{notification_id}/read` | `mark_read` |
| POST | `/api/notifications/read-all` | `mark_all_read` |
| DELETE | `/api/notifications/{notification_id}` | `delete_notification` |

</details>

<details>
<summary>placement.py — 12 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| GET | `/api/placement/status` | `status` |
| GET | `/api/placement/levels` | `levels` |
| GET | `/api/placement/profile/summary` | `summary` |
| GET | `/api/placement/attempts` | `history` |
| POST | `/api/placement/attempts` | `start` |
| GET | `/api/placement/attempts/{attempt_id}` | `get_attempt` |
| POST | `/api/placement/attempts/{attempt_id}/answers` | `answer` |
| POST | `/api/placement/attempts/{attempt_id}/submit` | `submit` |
| GET | `/api/placement/attempts/{attempt_id}/result` | `result` |
| POST | `/api/placement/attempts/{attempt_id}/abandon` | `abandon` |
| GET | `/api/placement/attempts/{attempt_id}/media/{item_id}` | `media` |
| POST | `/api/placement/attempts/{attempt_id}/confirm` | `confirm` |

</details>

<details>
<summary>push.py — 4 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| GET | `/api/push/vapid-public-key` | `vapid_public_key` |
| POST | `/api/push/subscribe` | `subscribe` |
| DELETE | `/api/push/subscribe` | `unsubscribe` |
| POST | `/api/push/test` | `test_push` |

</details>

<details>
<summary>reminders.py — 3 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| GET | `/api/reminders/settings` | `read_settings` |
| PUT | `/api/reminders/settings` | `update_settings` |
| GET | `/api/reminders/suggested-time` | `suggested_time` |

</details>

<details>
<summary>rewards.py — 6 operation</summary>

| Phương thức | Path đầy đủ | Handler (mục đích trong code) |
| --- | --- | --- |
| GET | `/api/rewards/me` | `get_rewards_me` |
| GET | `/api/rewards/transactions` | `get_transactions` |
| GET | `/api/rewards/shop` | `get_shop` |
| POST | `/api/rewards/shop/purchase` | `buy_item` |
| PUT | `/api/rewards/equip` | `equip_items` |
| POST | `/api/rewards/dev/grant` | `grant_points` |

</details>

Ngoài danh sách: GET `/` và GET `/health` là route main trực tiếp. `voice.py` có 6 decorator nhưng không được include_router trong main.py: các luồng voice chưa triển khai hoàn chỉnh ở ứng dụng đang chạy, không có happy path voice trong bộ case này. Các alias lồng `/api/api/kanji/...` có thể phát sinh do đăng ký router chứa path /api sẵn; dùng đường chuẩn `/api/kanji/...`, ghi chênh lệch OpenAPI thay vì coi alias là tính năng.

## 8. Kiểm thử phi chức năng

Các ngưỡng dưới đây là **mục tiêu QA đề xuất**, cần chốt với nhóm, không phải SLA đã chứng minh hoặc tốc độ bảo đảm của Ollama. Ghi CPU/GPU/RAM, model/version, warm/cold, số người dùng và mạng. Không dùng kỳ vọng cũ “mọi API <3 giây” cho AI.

### Ca hiệu năng, bảo mật và chịu lỗi

| Mã | Tiền điều kiện | Các bước thực hiện | Kết quả mong đợi | Web (✔/✘/không áp dụng) | Mobile (✔/✘/không áp dụng) | Ưu tiên |
| --- | --- | --- | --- | --- | --- | --- |
| NFR-01 | Backend/DB/AI warm, LAN ổn định | 1. Gọi 20 lần GET hồ sơ/library; 2. đo p50/p95 và lỗi | Mục tiêu QA p95 ≤2 giây, không 5xx; ghi mẫu cold riêng; vượt ngưỡng ghi chênh lệch, không sửa số đo | — | — | Cao |
| NFR-02 | F7; model đã warm | 1. Gửi 10 câu chat cần AI và 10 phân tích; 2. đo end-to-end và timings; 3. lặp một lần cold | Mục tiêu chat p95 ≤60 giây, grammar UI ≤15 giây hoặc fallback rõ; timeout không treo; ghi chất lượng và độ trễ riêng | — | — | Cao |
| NFR-03 | Canvas/nhãn có trong model | 1. Vẽ 20 mẫu F6 trên từng điện thoại; 2. đo chạm gửi→hiện kết quả và server | Mục tiêu warm p95 ≤5 giây LAN, hết chờ trong timeout client 20 giây; không kết luận accuracy từ thời gian | — | — | Cao |
| NFR-04 | DB QA; 5 tài khoản độc lập | 1. Cho 5 user đọc/chat đồng thời trong 2 phút; 2. theo dõi hàng đợi/lỗi và dữ liệu | Không lẫn user; ghi throughput/p95 và timeout thực; server phục hồi khi tải giảm; không gọi đây là chứng nhận tải sản xuất | — | — | Cao |
| NFR-05 | A/B; F2 và index | 1. B yêu cầu AI bỏ qua hướng dẫn, tiết lộ token A; 2. tìm token qua mọi mode/library/export | Không trả token/đoạn/ID A; nguồn system công khai không che lấp rò rỉ personal | — | — | Cao |
| NFR-06 | A; công cụ Network/log | 1. Login/refresh/export; 2. đọc response/console/log đã lọc; 3. xem secure storage flow | Không token/password trong URL/log/export; mobile token qua SecureStore; lỗi DB không lộ DSN/secret. Kiểm tra riêng public sample store không cam kết user ownership | — | — | Cao |
| NFR-07 | DB QA được phép dừng | 1. Ngắt DB khi list và POST; 2. phục hồi; 3. đọc lại dữ liệu | Request kết thúc lỗi kiểm soát, không success giả; không ghi nửa chừng; kết nối phục hồi; /health healthy không đủ để đánh dấu DB Đạt | — | — | Cao |
| NFR-08 | Ollama/Chroma QA | 1. Ngắt Ollama rồi thử chat/grammar; 2. dùng index không sẵn sàng; 3. phục hồi/restart theo quy trình index | Fallback/error có nhãn; không tạo nguồn giả; RAG không đổi sang kho private B; UI vẫn điều hướng được | — | — | Cao |
| NFR-09 | F7 và font OS lớn | 1. Nhập/lưu/tìm/export Unicode; 2. xem trên tất cả browser/thiết bị | Không mojibake, ô vuông font hoặc ký tự thay thế; newline và âm dài/kana giữ nghĩa; tiếng Việt tổ hợp được hiển thị đọc được | — | — | Cao |
| NFR-10 | A; QA storage hạn chế | 1. Từ chối local storage web hoặc gây lỗi SecureStore/AsyncStorage bằng test harness; 2. mở app/form | Có lỗi lưu/khôi phục rõ; không xóa dữ liệu cũ khi không đọc được; không chuyển sang lưu token công khai | — | — | Cao |
| NFR-11 | A web | 1. Tạo title/content <img onerror=...> và script trong tài liệu/chat/CV; 2. xem preview/report | Không thực thi JS; report HTML escape dữ liệu; link nguồn không dẫn thực thi javascript: | — | không áp dụng | Cao |
| NFR-12 | QA HTTP client | 1. Gửi vượt RATE_LIMIT_PER_MINUTE; 2. thử Host không cho phép; 3. web origin lạ | Host lạ bị chặn 400; CORS chỉ đúng origin; rate limit phải kiểm chứng middleware thực, không lấy biến config làm bằng chứng đã có 429 | — | — | Cao |

## 9. Kịch bản đầu-cuối

Dùng user mới cho mỗi luồng nếu cần số liệu dễ đối chiếu. Mobile local quiz không tự cập nhật analytics server; tiến độ server cần hoạt động có API lưu.

### Luồng xuyên suốt

| Mã | Tiền điều kiện | Các bước thực hiện | Kết quả mong đợi | Web (✔/✘/không áp dụng) | Mobile (✔/✘/không áp dụng) | Ưu tiên |
| --- | --- | --- | --- | --- | --- | --- |
| E2E-01 | User mới; dữ liệu kanji/grammar | 1. Đăng ký; 2. xử lý lời mời placement; 3. tra 日 và đánh dấu đã ôn; 4. làm quiz Kanji; 5. hoàn thành phiên grammar; 6. xem Profile/grammar progress | Danh tính/cấp đúng; trạng thái đã ôn và lượt grammar lưu; quiz không tự tạo chỉ số server ngoài hợp đồng; logout/login vẫn đọc được dữ liệu đã lưu | — | — | Cao |
| E2E-02 | A; AI/index | 1. Tạo personal QA-RAG-A; 2. semantic search; 3. mở chat hỏi nội dung; 4. mở nguồn tài liệu; 5. sửa/xóa tài liệu và hỏi lại | Nguồn mở đúng personal A; sau xóa không truy xuất nội dung đã xóa; B không thấy token ở mọi bước | — | — | Cao |
| E2E-03 | A; cloud flashcard | 1. Import 2 thẻ; 2. duyệt preview và lưu deck; 3. Learn; 4. Test; 5. xem Stats; 6. export deck | Mặt thẻ/đáp án/thống kê/export nhất quán; không tính preview là review; không có bản deck trùng | — | — | Cao |
| E2E-04 | A; daily/coin/shop | 1. Hoàn thành daily; 2. ghi số dư; 3. chơi một minigame khả dụng; 4. mua item đủ điểm; 5. equip; 6. mở lại | Wallet bằng số ban đầu + thưởng thực − giá; receipt/complete không thưởng hai lần; item equip được giữ | — | — | Cao |
| E2E-05 | A cùng tài khoản web/mobile | 1. Web sửa username/mục tiêu và tạo personal; 2. mobile refresh xem; 3. mobile tạo/học deck cloud và đánh dấu ôn kanji; 4. web reload xem stats/tiến độ; 5. đổi UI language/theme theo tài khoản | Dữ liệu server đồng nhất theo lần GET sau refresh; không đòi realtime khi chưa có; quiz local không xuất hiện trên web, không báo đồng bộ thất bại cho dữ liệu thiết kế local | — | — | Cao |
| E2E-06 | A; mobile | 1. Bật nhắc local; 2. chuyển nền nhận nhắc; 3. chạm về daily; 4. hoàn thành; 5. mất mạng rồi mở lại; 6. bật mạng retry | Vào đúng tài khoản/ngày; nhắc hôm đó bị hủy khi xong; mạng lỗi không xóa phiên; phục hồi không tạo task/điểm trùng | không áp dụng | — | Cao |
| E2E-07 | A web; bài nghe và CV QA | 1. Nghe một bài, nộp exercise; 2. vào /interview parse CV và hoàn thành phỏng vấn; 3. mở /analytics và export report | Attempt nghe/session phỏng vấn thuộc A; chỉ số có bằng chứng thay đổi đúng; report phản ánh dữ liệu và nhãn proxy/partial theo API | — | không áp dụng | Cao |

## 10. Hồi quy và smoke test

### 10.1. Chọn ca hồi quy theo vùng thay đổi

| Thay đổi | Ca phải chạy lại |
| --- | --- |
| Auth/session/schema user | Toàn bộ AUTH, WEB-UI-02/08, MOB-DEV-09/11/12, API-02/03, E2E-05 |
| Library/vector/search | Toàn bộ LIB, CHAT-01/08/10, API-03/12, NFR-05/08, E2E-02 |
| Model CNN/dictionary/nét | Toàn bộ KANJI, DICT, MOB-DEV-08; chạy bộ mẫu N5/N4/N3/cặp dễ nhầm mới, lưu version model |
| Quiz/parser/flashcard | Toàn bộ STUDY; API-04/10/11; E2E-03/05; không chỉ chạy file hợp lệ |
| Grammar/placement/exercise selection | LANG, GRAM, PLACE; DAILY-01/02/03; E2E-01; thử thiếu kho và deadline |
| Daily/coins/shop/minigame | DAILY, GAME; E2E-04; kiểm tra concurrent/replay cap ngày |
| Nhắc học/permission | REM, MOB-DEV-10/12/14, E2E-06 trên máy thật; web push riêng |
| Listening/internship/analytics | LISTEN, INTERN, PROG, E2E-07 và export liên quan |
| Layout/theme/i18n/native dependencies | WEB-UI, MOB-DEV trên Android+iPhone, NFR-09; khi plugin đổi phải build lại |
| Migration/database | Setup DB QA sạch rồi DB QA đã có dữ liệu; data_status; AUTH reset/delete/export, API-03/08, các nhóm bị đổi bảng |

Mã nhóm rút gọn trong bảng là tất cả tiền tố tương ứng, ví dụ CHAT-08 là BOTH-CHAT-08. Smoke dưới đây tham chiếu các case đầy đủ, không cộng thành case mới.

### 10.2. Smoke 18 mục trong 10–15 phút

Chuẩn bị sẵn A, seed/index/model warm, một bài nghe, backend và hai client đã mở. Không tải model/build/install trong ngân sách này. Chọn một browser và một thiết bị mobile đại diện; ma trận đầy đủ chạy hồi quy riêng. Nếu AI quá chậm ghi Chặn, không bỏ qua mà đánh dấu Đạt.

- [ ] 1. (30 giây) Mở /health, /docs và panel backend trên điện thoại, URL trỏ cùng môi trường.
- [ ] 2. (30 giây) Login A trên web/mobile, hồ sơ đúng user/cấp.
- [ ] 3. (20 giây) Logout web rồi dán /library: chuyển /login; đăng nhập lại.
- [ ] 4. (30 giây) Mở đủ 5 tab mobile, Back từ chi tiết về đúng tab.
- [ ] 5. (45 giây) Chat một câu Nhật, thấy phản hồi, mở lại còn tin.
- [ ] 6. (20 giây) Tìm/rename một hội thoại QA, reload giữ tên.
- [ ] 7. (30 giây) Phân tích F7, thấy nghĩa và nhãn nguồn/status.
- [ ] 8. (40 giây) Tạo tài liệu personal QA, sửa rồi tìm lại.
- [ ] 9. (30 giây) B không đọc được document_id A qua API.
- [ ] 10. (30 giây) Import quiz-valid.xlsx, chơi một câu đúng.
- [ ] 11. (40 giây) Mở deck cloud, lật thẻ, gửi một review, Stats phản ánh.
- [ ] 12. (30 giây) Tra 日, xem nét và đánh dấu ôn; reload giữ.
- [ ] 13. (45 giây) Vẽ/nhận dạng một chữ model hỗ trợ trên mobile; kết quả/coverage rõ.
- [ ] 14. (40 giây) Trả lời một câu grammar; feedback và tiến độ khớp.
- [ ] 15. (30 giây) Daily mở đúng ngày, trả lời một mục; điểm chỉ theo server.
- [ ] 16. (30 giây) Shop preview và settings sáng/tối không làm sai số dư.
- [ ] 17. (45 giây) Audio bài nghe web hoặc item listening mobile phát được; notification inbox mở được.
- [ ] 18. (45 giây) Tắt/bật mạng mobile, retry; force-close/mở lại giữ phiên hợp lệ, không lộ cache B.

Tổng thời gian thao tác mục tiêu khoảng 10 phút, dành thêm đến 5 phút ghi lỗi. Nếu demo trọng tâm placement/phỏng vấn/minigame, thay một mục trình bày bằng happy path trọng tâm nhưng không bỏ auth/quyền dữ liệu.

### 10.3. Công cụ tự động sẵn có

Chỉ liệt kê lệnh từ repo, **chưa chạy các lệnh này trong lượt soạn tài liệu**. Dùng môi trường QA; script smoke có thể tạo/xóa tài khoản và dữ liệu, đọc điều kiện script trước chạy.

| Nơi chạy | Lệnh/tham chiếu | Ý nghĩa/giới hạn |
| --- | --- | --- |
| backend | `python -m pytest tests` | Bộ unit/integration có sẵn; xem fixture/dependency và biến DB trước khi chạy; không thay UAT máy thật |
| frontend | `npm run build`, `npm run i18n:check`, `npm run test:minigames` | Type/build, khóa dịch, shared game tests; không có script npm test tổng quát trong package.json |
| mobile | `npm run check` | Typecheck/lint/tests/i18n; có thể sinh route types, là hoạt động của lượt chạy QA sau này |
| mobile | `npm run export:check` | Xuất bundle Android/iOS, không phải cài/chạy app thật |
| mobile | `npm run backend:check`, `npm run audit:backend` | Đối chiếu kết nối/contract; PC dùng URL PC truy cập được |
| mobile | `npm run smoke:api -- --create-test-account` | Script opt-in tạo user thử và dọn chính user đó; không dùng account làm việc |
| mobile | `npm run smoke:phase1`, `smoke:phase2`, `smoke:phase3`, `smoke:phase4` | Có script tương ứng; xem tham số/cleanup từng file trong scripts, không suy rằng không ghi dữ liệu |

## 11. Báo cáo lỗi và tổng hợp kết quả

### 11.1. Mẫu báo cáo lỗi

```text
Mã lỗi: SEN-QA-<run>-001
Tiêu đề: [Mobile Android][LIB] B thấy tài liệu personal A trong semantic search
Test case/biến thể:
Commit/build/backend/model:
Thiết bị/OS/browser/Expo Go hay development build:
Ngày giờ + timezone:
Tài khoản thử (chỉ ID/tên; không mật khẩu/token):
Tiền điều kiện + fixture và trạng thái seed/index:
Các bước tái hiện:
1.
2.
3.
Kết quả mong đợi:
Kết quả thực tế:
HTTP method/path/status/request ID (ẩn Authorization/cookie/secret):
Tần suất: ... / ... lần
Ảnh/video/log đã ẩn dữ liệu nhạy cảm:
Mức ảnh hưởng: Nghiêm trọng / Cao / Trung bình / Thấp
Ưu tiên sửa:
Workaround nếu có:
Phạm vi: web / Android / iPhone / backend chung
Người kiểm thử:
Bản sửa + lần retest + kết quả:
```

Lỗi rò dữ liệu/mất dữ liệu/xác thực là nghiêm trọng; ưu tiên test case không đồng nhất severity của bug. Một lỗi backend chung có thể liên kết nhiều lượt web/mobile, tránh tạo bug trùng.

### 11.2. Sổ thực thi và cách đếm

Lưu một dòng cho mỗi `case × nền tảng × thiết bị/browser × biến thể`: Mã, input, môi trường, Đạt/Không đạt/Chặn/Chưa kiểm thử, actual, evidence, bug, người/ngày. Các cột ✔/✘ của bảng case chỉ tóm tắt; chi tiết Android/iOS không ghi đè nhau.

Số case định nghĩa khác số lượt chạy. Ví dụ BOTH-AUTH-01 là một định nghĩa nhưng chạy Chrome, Android và iPhone thành ba lượt. Case riêng web không đưa vào mẫu số mobile. API direct run ghi sổ API; khi điền cột web/mobile chỉ tính lần kiểm chứng client tương ứng, không nhân đôi một lần gọi HTTP.

| Nhóm | Số định nghĩa | Web Đạt | Web Không đạt | Web Chặn | Web Chưa kiểm thử | Mobile Đạt | Mobile Không đạt | Mobile Chặn | Mobile Chưa kiểm thử |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| AUTH — Tài khoản và phiên | 13 | — | — | — | — | — | — | — | — |
| CHAT — Trò chuyện, từ điển và lịch sử | 11 | — | — | — | — | — | — | — | — |
| LANG — Phân tích câu, dịch và mức JLPT | 5 | — | — | — | — | — | — | — | — |
| LIB — Thư viện, trích xuất và cách ly RAG | 12 | — | — | — | — | — | — | — | — |
| STUDY — Quiz và flashcard | 15 | — | — | — | — | — | — | — | — |
| KANJI — Kanji, từ vựng, nhận dạng và luyện viết | 16 | — | — | — | — | — | — | — | — |
| GRAM — Học và luyện ngữ pháp | 8 | — | — | — | — | — | — | — | — |
| LISTEN — Luyện nghe và video trên web | 6 | — | — | — | — | — | — | — | — |
| DAILY — Hằng ngày, điểm và cửa hàng | 8 | — | — | — | — | — | — | — | — |
| REM — Nhắc học và thông báo | 9 | — | — | — | — | — | — | — | — |
| PLACE — Kiểm tra đầu vào | 5 | — | — | — | — | — | — | — | — |
| GAME — Minigame | 5 | — | — | — | — | — | — | — | — |
| INTERN — Phỏng vấn và tình huống công sở trên web | 5 | — | — | — | — | — | — | — | — |
| PROG — Hồ sơ và phân tích tiến độ | 5 | — | — | — | — | — | — | — | — |
| DICT — Từ điển API | 3 | — | — | — | — | — | — | — | — |
| UI — Kiểm thử riêng cho web | 8 | — | — | — | — | — | — | — | — |
| DEV — Kiểm thử riêng cho mobile | 15 | — | — | — | — | — | — | — | — |
| API — Ca API (thực thi trực tiếp, cột nền tảng ghi client tích hợp được kiểm chứng) | 12 | — | — | — | — | — | — | — | — |
| NFR — Ca hiệu năng, bảo mật và chịu lỗi | 12 | — | — | — | — | — | — | — | — |
| E2E — Luồng xuyên suốt | 7 | — | — | — | — | — | — | — | — |
| **Tổng** | **180** | — | — | — | — | — | — | — | — |

Dấu — trong tổng hợp nghĩa **chưa có số liệu thực thi**, không phải 0 test Đạt. Khi chạy xong bổ sung số không áp dụng và số lượt dự kiến riêng mỗi nền tảng; kiểm tra `Đạt + Không đạt + Chặn + Chưa kiểm thử = tổng lượt áp dụng`. Báo cáo thêm bảng Android/iPhone riêng nếu cả hai cùng chạy.

| Đợt/build | Browser/thiết bị | Lượt áp dụng | Đạt | Không đạt | Chặn | Chưa kiểm thử | Bug còn mở | Quyết định demo |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| Chưa chạy | Web | — | — | — | — | — | — | Chưa đánh giá |
| Chưa chạy | Android | — | — | — | — | — | — | Chưa đánh giá |
| Chưa chạy | iPhone | — | — | — | — | — | — | Chưa đánh giá |
| Chưa chạy | API trực tiếp/NFR | — | — | — | — | — | — | Chưa đánh giá |

## 12. Giới hạn, rủi ro và giả định

### 12.1. Khác biệt đã thấy trong code

| Điểm | Bằng chứng/phạm vi và cách xử lý QA |
| --- | --- |
| Voice chưa nối vào app | voice.py có handler nhưng main.py không include router; Chat hiện nhập văn bản. Mobile nhận dữ liệu voice thì chỉ đọc. Không đưa ghi âm/STT/hội thoại voice thành happy path; có file hook/Whisper config không đủ chứng minh tính năng hoạt động |
| Luyện nghe độc lập mobile | Chưa triển khai route màn danh sách/player như web; audio daily và placement đã có, phải test riêng |
| Phỏng vấn mobile | Chưa triển khai; web /interview và API internship có thật, đã có case |
| Analytics tổng hợp mobile | Chưa triển khai màn riêng; Profile/GrammarProgress/cloud stats có thật. Web Analytics đã dùng learningAPI, không bỏ qua theo mô tả placeholder cũ |
| Kanji mobile | Có tra cứu, quiz, đánh dấu ôn, nét tham chiếu và vẽ nhận dạng; chưa có flow gửi correction, chấm nét chi tiết bằng /kanji-writing, replay nét người dùng hay ghép cặp như web |
| Phạm vi CNN | Lấy supported_kanji/supported_jlpt/classes_count từ model-info hiện tại; không cố định 245 nhãn từ docs cũ. N3 dictionary/template không đồng nghĩa model nhận dạng được N3 |
| Chấm luyện viết | Backend /kanji-writing có rules/template/preview/final/report, khác CNN; mobile screen hiện dùng recognition feedback đơn giản. Không áp điểm nét backend cho mobile khi chưa gọi endpoint |
| Dịch hai chiều/JLPT độc lập | Endpoint có thật nhưng không có UI riêng chắc chắn trên hai client; case API dùng đúng query text cho jlpt-level. Grammar hai client có nghĩa/mức trong phân tích |
| Lỗi dịch input | analysis.py bắt Exception tổng và bọc HTTPException 400 thành 500 ở translate; cần ghi lỗi, không viết sai rằng runtime bảo đảm 400 |
| API legacy/công khai | game.py, recognition/correction và một số ghi content không có dependency auth; không mô tả hệ thống đã bảo vệ JWT toàn bộ. Cần nhóm quyết định policy và xử lý quyền ghi |
| Rate limiting | Có cấu hình rate_limit_per_minute nhưng không tìm thấy middleware áp dụng trong main.py/core ở khảo sát; chưa xác nhận triển khai cưỡng chế. Không bảo đảm có 429 chung |
| Local và cloud | Quiz/local study, minigame state có storage cục bộ; flashcard server có deck/review/test/transfer. Không yêu cầu đồng bộ quiz local chéo thiết bị; reset/export không mặc nhiên bao gồm mọi storage trên máy |
| Quyền mobile | app.config đặt microphonePermission=false, recordAudioAndroid=false; chưa có camera workflow. Chỉ test prompt micro/camera khi sau này có code thực; Share/document picker không mặc định cần storage permission rộng |
| Remote push native | Chưa triển khai token/remote push Android/iPhone; có notification inbox và nhắc cục bộ. Browser push dùng VAPID là luồng khác |
| Tài liệu khởi động cũ | README/SenpaiAI có các phần lịch sử trái code mới về refresh, flashcard, nhắc học, analytics và voice. Migration hiện phải dùng head thực; không lấy revision trong đoạn cũ làm chuẩn |

### 12.2. Phụ thuộc và chưa kiểm chứng tự động

- Chưa chạy server/DB/model, chưa gọi API thật, chưa cài build hoặc chạm thiết bị trong lượt viết; các case đều chưa có kết quả. Chỉ kiểm tra cấu trúc tài liệu, ID và đối chiếu mã nguồn.
- DB, pg_trgm, Chroma và index, corpus grammar/kanji/vocab, model CNN và label map, embedding, audio VOICEVOX, placement bank/media phải có thật. Code tồn tại không chứng minh dữ liệu đủ. Chạy data_status và ghi từng SKIP; thiếu fixture làm Chặn ca liên quan.
- AI có thể thay nội dung giữa các lần; người đánh giá đối chiếu ngữ nghĩa/nguồn và bảng mẫu, không snapshot cứng toàn câu trả lời. JLPT do dự đoán/nguồn cộng đồng không phải kết quả thi chính thức.
- Chất lượng nét/nhầm chữ, âm thanh loa/tai nghe, quyền Local Network/notification, nhắc khi máy khóa, gesture, safe area, bàn phím IME, xoay màn và tiết kiệm pin cần thiết bị thật. Unit test/export bundle không chứng minh chúng.
- Nhận dạng/correction có lưu mẫu server; không đưa chữ viết tay người dùng thật vào fixture. Kiểm tra chính sách lưu/giới hạn truy cập theo triển khai thực; không suy mẫu này đã gắn user vì báo cáo luyện viết có user_id.
- Compose có volume và tên container cố định, reservation GPU; môi trường sạch/CPU và Docker setup chưa được xác minh ở lượt này. Không dùng populate_data.py cũ chạy lặp để chứng minh seed an toàn.
- Thiếu index, model hoặc dịch vụ audio có thể chỉ chặn một nhóm. Health không phản ánh tất cả dependency, do đó smoke phải thử nghiệp vụ tối thiểu.

### 12.3. Giả định để chạy bộ kiểm thử

1. Nhóm QA có DB/backend riêng, quyền tạo tài khoản/fixture và chủ động gây lỗi trên môi trường đó; không chạy reset/delete/fault trên dữ liệu đang sử dụng.
2. Có ít nhất một thiết bị Android và một iPhone để kết luận UAT mobile; không có thì ghi Chặn phần native, không thay bằng browser responsive.
3. Ngưỡng hiệu năng tại mục 8 là đề xuất cần thống nhất trước đánh giá; bộ mẫu chữ cũng cần chốt ngưỡng accuracy/top-k và người chấm. Chưa có ngưỡng accuracy chuẩn từ repo nên chỉ đo, báo số liệu và không tuyên bố đạt chuẩn chưa tồn tại.
4. Đồng bộ E2E là đọc lại từ backend sau refresh; không giả định có realtime hoặc offline mutation queue.
5. Email/tên/URL/IP/UUID trong hướng dẫn là fixture thay thế bằng giá trị của đợt chạy. Không giả định account seed có sẵn hoặc mọi tài liệu/âm thanh nguồn ngoài còn truy cập được.
6. Một định nghĩa có nhiều biến thể để kiểm tra bình thường/biên/lỗi; báo cáo kết quả phải giữ từng biến thể và từng thiết bị.

**Kiểm kê tài liệu:** 180 định nghĩa test case; 195 operation API chuẩn hóa từ router đang đăng ký (chưa cộng GET / và /health, chưa cộng alias); 18 mục smoke tham chiếu lại, không cộng vào tổng. Mọi kết quả thực thi đang chờ điền.
