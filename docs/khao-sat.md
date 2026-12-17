# KHẢO SÁT REPOSITORY SENPAIAI

Ngày khảo sát: 17/12/2026. Kết quả phân tích chi tiết: [Báo cáo phân tích thiết kế hệ thống](bao-cao-pttk.md).

## 1. Phạm vi và phương pháp

Khảo sát các nhóm mã, cấu hình, học liệu, script, migration, test và tài liệu trong repository; đọc luồng ứng dụng từ entrypoint đến API, service, model và client. Dùng AST để lập danh mục bảng/cột, HTTP handler và DTO mà không import ứng dụng. Đối chiếu đăng ký router với điểm gọi ở web/mobile; ưu tiên mã đang có khi tài liệu lịch sử mâu thuẫn. Không tìm thấy AGENTS.md trong bước tìm ban đầu.

Không tuyên bố đã đọc từng trọng số mô hình, từng pixel hoặc mọi bản ghi dữ liệu. Dependency cài sẵn, cache, file nhị phân/media/font/nén, mẫu nét người dùng và dữ liệu runtime được kiểm kê ở mức phù hợp, không sao chép nội dung. Tệp môi trường chỉ được xem xét tên biến/cấu hình mẫu cần thiết và che dòng nhạy cảm; không đọc `.env` cá nhân để đưa vào báo cáo. Kiểm kê diện rộng bỏ qua lockfile, thư mục dependency/cache/môi trường và văn bản dữ liệu lớn hơn 8 MiB. Phần 7 ghi số tệp đã đọc và loại trừ.

Đây là khảo sát tĩnh ứng dụng, chưa phải nghiệm thu hệ thống. Không khởi động server, sửa mã nguồn, migration/seed, gọi AI học tiếng Nhật, tải model hoặc chạy tác vụ làm thay đổi dữ liệu người học. Kết quả ban đầu gồm hai tài liệu Markdown. Theo yêu cầu hoàn thiện bằng UML-MCP, bộ mã Mermaid, ảnh SVG/PNG, thư viện xem ảnh và công cụ tái lập tài liệu được bổ sung trong `docs/diagrams/`; công cụ tạo phụ lục tạm của lần khảo sát đầu đã được loại bỏ.

## 2. Bản đồ repository

**Bảng KS-1. Nội dung các nhóm thư mục và entrypoint.** Cây mã hiện tại được ưu tiên hơn `project_tree.txt` hoặc hướng dẫn nhánh cũ.

| Vị trí | Nội dung thực tế | Vai trò |
|---|---|---|
| `backend/app/` | core, api, models, repositories, services, utils, data | Backend FastAPI; entrypoint `app.main:app` |
| `backend/alembic/versions/` | Migration từ 0001 đến 0034 | Tiến hóa schema; cần xác nhận head DB thực tế |
| `backend/ml/` | CNN, train/evaluate/promote, model, label map và manifest | Nhận dạng Kanji; số lớp không chứng minh accuracy |
| `backend/scripts/` | setup/check/import/seed/audit/evaluate | Tái lập và kiểm tra dữ liệu/model |
| `backend/tests/` | Test Python, fixture | Bằng chứng có ca kiểm thử, không phải kết quả chạy mới |
| `frontend/src/` | pages, components, features, services, i18n | React web, gồm phỏng vấn/cảnh Three.js |
| `frontend/tests/` | Test Node và browser scripts/fixtures | Kiểm tra logic, UI và hợp đồng |
| `mobile/app/`, `mobile/src/` | Expo route, screen, API, auth, features, theme, i18n | App native; có voice, không có màn phỏng vấn |
| `mobile/tests/`, `mobile/scripts/`, `mobile/docs/` | Test, smoke, kiểm tra/export, parity | Tài liệu nêu giới hạn kiểm chứng thiết bị |
| `shared-games/` | Logic/hợp đồng game và bộ test | Dùng chung web/mobile |
| `database/init.sql` | Extension, enum, quyền ban đầu | Không phải toàn bộ DDL nghiệp vụ |
| `docs/` và tài liệu gốc | Hướng dẫn, báo cáo tính năng, kết quả lịch sử | Cần đối chiếu code và điều kiện lần chạy |
| `scripts/` | Script dữ liệu, KanjiVG, tạo/render asset | Công cụ bổ trợ |
| Compose/Dockerfile/start/stop/setup | Dịch vụ local, volume, healthcheck, script phát triển | Chưa đủ bằng chứng production |
| `main.py` gốc | Mẫu PyCharm `print_hi` | Không phải backend entrypoint |
| `chroma_db/`, môi trường/cache/tmp | Index và dữ liệu cục bộ | Không dùng mẫu cá nhân để minh họa |

## 3. Công nghệ

**Bảng KS-2. Công nghệ tìm thấy và nguồn chứng minh.** Đây là khai báo dependency/cấu hình, chưa phải xác nhận phiên bản đang cài.

| Nhóm | Công nghệ | Nguồn |
|---|---|---|
| Web | React 18, TypeScript 5, Vite 4, Tailwind 3, Router 6, Query 3, Axios, i18next, Three.js | `frontend/package.json` |
| Mobile | Expo 58, React Native 0.88, React 19, TypeScript 6, Expo Router, Query 3, SecureStore/Audio/Speech/Notifications | `mobile/package.json` |
| Backend | Python/FastAPI/Pydantic/SQLAlchemy/Alembic, psycopg2, bcrypt/JWT | `backend/requirements.txt`, `backend/app/core/` |
| Quan hệ | PostgreSQL 15; SQLite được hỗ trợ trong tạo engine/test | `docker-compose.yml`, `core/database.py` |
| Vector | JSON file + NumPy trong lớp tên ChromaDBService, embedding Ollama | `services/vector_db.py`; chromadb có dependency nhưng không được dùng làm collection ở lớp này |
| AI | Ollama: Settings mặc định Qwen 2.5 3B, Compose override Gemma 2B; nomic-embed-text; OpenAI tùy chọn qua LangChain | `core/config.py`, `services/llm_service.py`, `services/ollama_service.py`, Compose |
| Kanji/ngôn ngữ | PyTorch CNN, KanjiVG, Janome, pykakasi | `backend/ml/`, `services/grammar_*`, `services/kanji_*` |
| Audio/nhắc học | VOICEVOX, faster-whisper, APScheduler, Web Push | requirements, service và Compose; STT thuộc voice chưa mount |
| Vận hành | Docker Compose; Redis khai báo tùy chọn | Chưa thấy cache Redis được tích hợp vào luồng nghiệp vụ chính |

## 4. Tác nhân và chức năng

**Bảng KS-3. Tác nhân được tìm thấy.** Không suy diễn vai trò từ nhu cầu thông thường của một hệ thống học tập.

| Tác nhân | Bằng chứng và phạm vi |
|---|---|
| Khách | Register/login và handler công khai thực sự trong API |
| Người học có tài khoản hoạt động | `User`, dependency `get_current_active_user`, các kiểm tra chủ sở hữu |
| Người vận hành | Script migration/seed/setup/check/train/promote; không phải vai trò đăng nhập |
| Dịch vụ AI/media/push/nguồn ngoài | Phụ thuộc được gọi từ service hoặc client |
| Giáo viên/quản trị ứng dụng | Chưa tìm thấy role/admin trong User; không coi là tác nhân có chức năng hiện hành |

**Bảng KS-4. Module, chức năng và trạng thái.** “Đã triển khai” nghĩa có mã và tích hợp tương ứng; cần chạy lại để nghiệm thu. Mã FR và đặc tả chi tiết ở báo cáo.

| Nhóm | Chức năng | Trạng thái | Bằng chứng |
|---|---|---|---|
| Tài khoản | Register/login/refresh/logout/me/export/reset/delete | Đã triển khai | `api/auth.py`, `services/auth_sessions.py` |
| Đầu vào | Legacy/v2, cấp khả dụng, attempt, answer/revision, submit/confirm | Đã triển khai; tùy ngân hàng | `api/placement.py`, `services/placement_*` |
| Chat | Hỏi đáp có căn cứ, hội thoại/thư mục/ghim, lịch sử, feedback | Đã triển khai | `api/chat*.py`, `services/chat_*` |
| Phân tích | Ngữ pháp, dịch, JLPT văn bản, báo dịch sai | Đã triển khai; có partial | `api/analysis.py`, `services/grammar_pipeline.py` |
| Ngữ pháp | Bài học, progress, session, sinh/lưu bộ bài | Đã triển khai | `api/grammar_lessons.py`, `api/grammar_practice.py` |
| Thư viện | System/personal, CRUD, file/URL, search/gợi ý | Đã triển khai | `api/library.py`, `services/library_*`, `document_access.py` |
| Từ điển/Kanji | Tra cứu nghĩa/đọc/ví dụ/nét, quiz, dictionary | Đã triển khai; POST cần rà soát quyền | `api/kanji.py`, `api/dictionary.py` |
| Viết tay | CNN tra chữ, luyện theo template, ghi chú/progress/report | Đã triển khai; chất lượng cần đo riêng | `api/kanji_writing.py`, `api/kanji_notes.py`, `api/kanji_study.py`, `ml/` |
| Flashcard tài khoản | Deck/card, import/export, queue, Learn/Test/stats | Đã triển khai | `api/flashcards.py`, `services/flashcard*` |
| Quiz/flashcard legacy | Tạo/import/chơi | Có mã; giới hạn lưu bền và cô lập tài khoản | `api/game.py`, `services/game_service.py` |
| Hằng ngày | Chọn bài, chấm, hoàn thành/thưởng, xem lại | Đã triển khai | `api/daily.py`, `services/daily_*` |
| Nghe | Bài/audio/exercise/attempt, tạo từ thư viện/video/phụ đề | Đã triển khai; phụ thuộc media | `api/listening.py`, `services/listening_*` |
| Tiến độ | Overview/roadmap/mastery/reports/goals | Đã triển khai | `api/learning.py`, `services/learning_*` |
| Game/xu/shop | Game web/native, sự kiện học, rounds/reward, mua/equip | Đã triển khai | `shared-games/`, `api/minigame_*.py`, `api/rewards.py` |
| Nhắc học | Settings, notifications, push, local mobile | Đã triển khai; cần cấu hình/quyền thiết bị | `api/reminders.py`, `notifications.py`, `push.py`, mobile reminder providers |
| Phỏng vấn/CV | Interview/workplace, CV, chấm/góp ý, 3D | Web/backend có mã; không có mobile | `api/internship.py`, `services/internship_service.py`, `frontend/src/pages/InternshipRoleplay.tsx` |
| Voice | Tình huống, STT, turn/feedback/end, UI mobile | Làm dở tích hợp: chưa include router | `api/voice.py`, `mobile/src/screens/VoiceScreen.tsx` |
| Ngôn ngữ/theme | Việt/Anh, chủ đề và nền | Đã triển khai | i18n/theme hai client, ui_language |
| Production/đánh giá chuẩn | Backup/SLA/quota tiền/benchmark độc lập | Chưa đủ bằng chứng, chỉ là hướng đề xuất | Các mục BS trong báo cáo |

## 5. Phát hiện cần chú ý

**Bảng KS-5. Sai lệch giữa mô tả và mã, cùng cách xử lý trong báo cáo.** Không sửa mã nguồn trong nhiệm vụ tài liệu này.

| Nội dung dễ hiểu sai | Bằng chứng | Kết luận sử dụng |
|---|---|---|
| ChromaDB đang là kho vector runtime | `vector_db.py` ghi JSON và tính similarity NumPy | Mô tả đúng JSON/NumPy; phân biệt dependency và thực thi |
| Không có fallback embedding giả | `get_embedding` có fallback hash token/bigram | Ghi rõ hạn chế tái lập, chất lượng và trộn vector |
| Có màn voice nên voice hoạt động | Có VoiceScreen/voice.py nhưng thiếu import/include voice router trong main | Ghi làm dở tích hợp, endpoint chưa mount |
| Migration tới 0025/develop chưa có placement | Cây mã có 0034 và placement API/model/UI | Không dùng mô tả nhánh khác làm trạng thái hiện hành |
| Startup chỉ cảnh báo | Lifecycle vẫn create_all một phần, sync bundled grammar tùy cấu hình | Phân biệt comment warn_data_state với toàn lifecycle |
| Đăng nhập UI bảo vệ mọi API | POST Kanji/vocabulary, game và CV parse/upload thiếu dependency user | Nêu đúng quyền hiện tại, cần kiểm tra trước public |
| Mỗi endpoint chỉ có một prefix chuẩn | Kanji có decorator /api cộng include /api | Phụ lục API liệt kê cả alias lặp |
| ChatHistory có FK đến conversation | ORM chỉ có UUID/index ở conversation_id | Không vẽ thành FK cưỡng chế |
| 612 lớp CNN là độ chính xác | Manifest có ghi chú coverage không phải accuracy | Chỉ báo độ phủ nhãn, yêu cầu đánh giá độc lập |
| Có rate limit toàn API | Chỉ thấy Settings.rate_limit_per_minute | Chỉ xác nhận giới hạn từng service có dùng |
| Mobile giống toàn bộ web | Parity và route không có interview mobile; video mở ngoài | Ghi khác biệt, chưa chứng nhận thiết bị thật |

Ngoài ra, `game_service.py` dùng danh sách toàn cục; global exception handler trả `str(exc)`; web lưu access/refresh trong localStorage; JWT không có sid vẫn có nhánh xác minh. Đây là điểm cần rà soát, chưa phải kết quả kiểm thử xâm nhập.

## 6. Đối chiếu và những thông tin chưa có

Ưu tiên bằng chứng: entrypoint/router → service/repository → model/DTO/migration → client gọi API → test → tài liệu lịch sử. Báo cáo phân biệt chức năng có code, phần thiếu tích hợp và đề xuất chưa triển khai. Phụ lục A mô tả bảng/cột; B liệt kê API/alias/quyền/request/response/lỗi; C ghi DTO; D ghi route. Không suy số bản ghi DB, chất lượng AI hoặc test pass từ số lượng tệp.

Các mục **[CẦN BỔ SUNG]** được theo dõi bằng mã: BS-01 nghiệp vụ/chỉ tiêu sư phạm; BS-02 SLA/tải; BS-03 backup/restore; BS-04 riêng tư/chi phí AI; BS-05 triển khai; BS-06 schema JSON và DB thực tế; BS-07 OpenAPI/hợp đồng động; BS-08 UI/thiết bị; BS-09 chất lượng AI/độ phủ; BS-10 kiểm thử mới theo commit. Xem Bảng 12.1 và danh sách kiểm tra tại mục 12.2 của báo cáo.

Không chạy test nghiệp vụ trong lần khảo sát; kiểm tra tài liệu bằng AST, đối chiếu đường dẫn nguồn/cấu trúc và kiểm tra thay đổi chỉ trong docs. Các kết quả lịch sử ở `TESTING.md`, `docs/` và `mobile/docs/` phải được đọc cùng ngày/môi trường ghi nhận, không chuyển thành kết quả mới.

## 7. Kết quả kiểm kê tĩnh diện rộng

**Bảng KS-6. Quy mô mã đã đối chiếu.** Số lượng là khai báo trong mã, không phải dữ liệu runtime hoặc số test pass. Handler nhiều decorator chỉ tính một lần.

| Hạng mục | Số lượng |
|---|---|
| Bảng ORM | 53 |
| Cột ORM | 522 |
| Module API có HTTP handler | 27 |
| HTTP handler trong api/ | 200 |
| DTO Pydantic có trường được trích | 139 |
| Route web | 37 |
| Tệp route Expo | 50 |
| Tệp văn bản đọc trong kiểm kê diện rộng | 1149 |

**Bảng KS-7. Tệp văn bản đã đọc theo nhóm.** Đọc mã, cấu hình, tài liệu, test và dữ liệu văn bản tối đa 8 MiB/tệp; loại các tệp đầu ra của lượt này.

| Nhóm | Số tệp |
|---|---|
| (gốc) | 18 |
| backend | 407 |
| database | 1 |
| docs | 58 |
| frontend | 308 |
| mobile | 300 |
| scripts | 11 |
| shared-games | 46 |

**Bảng KS-8. Tệp kiểm kê nhưng không đọc nội dung chi tiết.** Thư mục dependency/cache/môi trường/mẫu người dùng bị bỏ qua trước bước đếm. Không tuyên bố đọc trọng số mô hình hoặc từng SVG.

| Nhóm | Số tệp ngoài thư mục đã bỏ qua |
|---|---|
| Môi trường: không trích nội dung | 5 |
| Binary/media/SVG/XML và định dạng khác | 324012 |
| Lockfile: kiểm kê hiện diện | 2 |

Số lỗi đọc tệp: 0. Kiểm kê không truy vấn DB, không đọc .env, không trích dữ liệu tài khoản/CV/audio/mẫu nét người học.

## 8. Hoàn thiện biểu đồ theo UML-MCP

Theo yêu cầu bổ sung, đã áp dụng skill `uml-mcp-diagrams` cùng hướng dẫn Mermaid/batch từ repository UML-MCP. Báo cáo được hoàn thiện thành 29 hình, đủ tám nhóm: use case tổng quát, use case chi tiết, lớp, trình tự, trạng thái, thành phần, hoạt động và triển khai. Hai use case chi tiết bổ sung mô tả đầu vào và Kanji; biểu đồ module được phân biệt với lớp ORM thật. Ma trận Bảng 11.3 trong báo cáo liên kết FR, use case, hình và ca kiểm thử.

Mỗi hình có mã Mermaid, SVG và PNG cục bộ trong [docs/diagrams](diagrams/README.md), cùng catalog/validation/render metadata và checksum ở `manifest.json`. Đã dùng MCP HTTP để validate nghiêm ngặt và render qua backend của UML-MCP, tải tệp đầy đủ, kiểm tra chữ ký/nhãn và mở các trang liên hệ ảnh để rà soát. Các vấn đề màu nhãn HTML, nền trong suốt, bố cục tổng quan và nhãn vòng lặp chồng nhau đã được hiệu chỉnh trong tài liệu. Các ảnh được nhúng vào báo cáo và [thư viện HTML](diagrams/index.html); mã Mermaid vẫn được giữ để chỉnh sửa.

Việc render sơ đồ là kiểm chứng tài liệu, không thay thế kết quả chạy test ứng dụng, CSDL thực tế, đánh giá AI hay nghiệm thu thiết bị. Những mục BS-01 đến BS-10 chưa được chứng minh vẫn giữ nguyên. Chỉ nội dung tài liệu/DSL được gửi tới renderer; không gửi mã ứng dụng, cấu hình bí mật hoặc mẫu dữ liệu cá nhân.
