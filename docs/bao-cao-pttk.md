# BÁO CÁO PHÂN TÍCH THIẾT KẾ HỆ THỐNG SENPAIAI

Ngày khảo sát: 17/12/2026. Phạm vi: bản sao repository tại thời điểm khảo sát. Báo cáo được lập bằng phân tích tĩnh; không xác nhận trạng thái CSDL đang chạy, độ chính xác mô hình hay kết quả nghiệm thu trên thiết bị. Tài liệu khảo sát kèm theo: [khao-sat.md](khao-sat.md).

Quy ước trạng thái: **Đã triển khai** là có mã xử lý và điểm tích hợp trong ứng dụng; **Làm dở** là có mã nhưng còn thiếu tích hợp hoặc có giới hạn được chỉ rõ; **Dự kiến/đề xuất** là nội dung định hướng, chưa coi là chức năng hiện hành. “Đã triển khai” không đồng nghĩa đã kiểm thử thành công trong lần khảo sát này. Các tên trường xác thực dưới đây chỉ mô tả cấu trúc; không chứa giá trị bí mật hoặc dữ liệu người học.

### Danh mục biểu đồ phân tích thiết kế

**Bảng 0.1. Vị trí tám nhóm biểu đồ trong báo cáo.** Tất cả biểu đồ được viết bằng Mermaid. Use case, thành phần và triển khai dùng flowchart với ranh giới hệ thống/module/nút triển khai; đây là cách biểu diễn tương đương phục vụ tài liệu, không phải ký pháp UML chuyên dụng của Mermaid. Các biểu đồ là hình chiếu rút gọn của mã hiện có; thuộc tính đầy đủ xem Phụ lục A và C.

Bản hoàn thiện áp dụng quy trình [UML-MCP diagrams](https://github.com/antoinebou12/uml-mcp/blob/main/plugins/uml-mcp/skills/uml-diagrams/SKILL.md): đối chiếu danh mục renderer, validate nghiêm ngặt, render ảnh, tải bản đầy đủ và kiểm tra nhãn. Các tệp `.mmd`, SVG/PNG và checksum được lưu trong `docs/diagrams/`; hình trong báo cáo dùng ảnh cục bộ, mã Mermaid được giữ để tái lập. UML-MCP chỉ là công cụ biên soạn tài liệu, không phải thành phần runtime hay công nghệ AI của SenpaiAI. Use case là góc nhìn chức năng, trình tự/hoạt động là hành vi, trạng thái là vòng đời đối tượng, lớp là cấu trúc dữ liệu, thành phần là phụ thuộc phần mềm, triển khai là môi trường thực thi.

| Nhóm biểu đồ | Hình | Nội dung |
|---|---|---|
| Use case tổng quát | 3.1 | Tác nhân và phạm vi chức năng toàn hệ thống |
| Use case chi tiết | 3.2–3.8 | Tài khoản, chat AI, ngữ pháp, học liệu/nghe, luyện tập/thưởng, đầu vào và Kanji |
| Lớp | 7.2–7.4 | Các lớp ORM tài khoản/chat, ngữ pháp và flashcard; Hình 7.1 bổ trợ phụ thuộc module |
| Trình tự | 4.2, 4.4–4.7 | Chat, luyện viết, bài hằng ngày, refresh phiên và lưu tiến độ ngữ pháp |
| Trạng thái | 4.9–4.11 | Tiến độ bài ngữ pháp, đánh giá đầu vào v2 và phiên đánh giá flashcard |
| Thành phần | 5.2 | Client, thành phần trong backend và dịch vụ phụ thuộc |
| Hoạt động | 4.1, 4.3, 4.8, 10.1 | Chat, đánh giá đầu vào, học ngữ pháp và pipeline phân tích |
| Triển khai | 5.3 | Trình duyệt/thiết bị Expo, Docker host, service, cổng và volume |

## 1. Tổng quan

### 1.1. Bối cảnh và mục tiêu

SenpaiAI là nền tảng hỗ trợ học tiếng Nhật, kết hợp học liệu, luyện tập, theo dõi tiến độ và trợ lý AI. README giới thiệu LLM và RAG; mã hiện tại mở rộng sang ứng dụng Expo, bài đầu vào, Kanji viết tay, flashcard, bài nghe, bài hằng ngày, trò chơi và mô phỏng phỏng vấn. Mục tiêu có thể xác định từ mã là cung cấp môi trường học tập tích hợp, cá nhân hóa theo cấp JLPT và lưu bằng chứng học tập theo tài khoản. Chỉ tiêu hiệu quả sư phạm, nhóm người học khảo sát và yêu cầu nghiệp vụ được phê duyệt: **[CẦN BỔ SUNG BS-01]**.

### 1.2. Phạm vi và người sử dụng

Phạm vi thực tế bao gồm web, ứng dụng di động, REST API, CSDL quan hệ, học liệu và pipeline AI cục bộ/cấu hình dịch vụ ngoài. Tác nhân nghiệp vụ chính là người học. Khách chưa đăng nhập sử dụng các API công khai thực sự được khai báo. Người vận hành chạy migration, seed, kiểm tra dữ liệu và dịch vụ; chưa tìm thấy vai trò quản trị ứng dụng trong model `User`. Không suy diễn thêm vai trò giáo viên, phụ huynh hay quản trị viên có RBAC.

Mobile có các màn học tập nhưng không có màn phỏng vấn tương ứng web; `mobile/docs/WEB_PARITY_20261216.md` ghi rõ loại phần này khỏi phạm vi mobile. Chức năng voice có mã phía client và server nhưng router chưa đăng ký vào ứng dụng chính.

**Bảng 1.1. Công nghệ được chứng minh bởi cấu hình và mã.** Phiên bản là khai báo dependency, không phải kết quả kiểm kê môi trường đã cài.

| Thành phần | Công nghệ | Bằng chứng |
|---|---|---|
| Web | React 18, TypeScript 5, Vite 4, Tailwind CSS 3, React Router 6, React Query 3, Axios, i18next; Three.js cho cảnh phỏng vấn | `frontend/package.json`, `frontend/src/App.tsx` |
| Mobile | Expo 58, React 19, React Native 0.88, Expo Router, TypeScript 6, React Query 3; SecureStore, Audio, Speech, Notifications | `mobile/package.json`, `mobile/app/`, `mobile/src/` |
| Backend | Python, FastAPI 0.104.1, Pydantic 2, SQLAlchemy 2, Alembic | `backend/requirements.txt`, `backend/app/main.py` |
| Dữ liệu chính | PostgreSQL 15 trong Compose; SQLite được hỗ trợ ở lớp tạo engine và một số test | `docker-compose.yml`, `backend/app/core/database.py` |
| Tìm kiếm vector | Lớp `ChromaDBService` thực tế lưu `knowledge_vectors.json`, dùng NumPy và embedding Ollama; dependency ChromaDB vẫn tồn tại | `backend/app/services/vector_db.py` |
| AI ngôn ngữ | Ollama: Settings mặc định `qwen2.5:3b`, Compose override `gemma:2b`; embedding `nomic-embed-text`; nhánh OpenAI qua LangChain với `gpt-3.5-turbo` | `core/config.py`, `services/llm_service.py`, `services/ollama_service.py` trong `backend/app/`; `docker-compose.yml` |
| AI khác | PyTorch CNN Kanji, Janome, pykakasi; faster-whisper cho module voice; VOICEVOX cho audio | `backend/ml/`, `backend/app/services/`, `backend/requirements.txt` |
| Vận hành | Docker Compose, APScheduler, Web Push; Redis được khai báo tùy chọn, chưa thấy tích hợp cache Redis trong luồng chính | `docker-compose.yml`, `backend/app/services/reminder_scheduler.py` |

## 2. Phân tích yêu cầu

### 2.1. Tác nhân

**Bảng 2.1. Tác nhân và phạm vi tương tác.** Tác nhân dịch vụ thể hiện phụ thuộc kỹ thuật, không phải vai trò đăng nhập.

| Mã | Tác nhân | Phạm vi được tìm thấy |
|---|---|---|
| A-01 | Khách | Đăng ký/đăng nhập; tra cứu công khai, một số bài nghe đã công bố; cả một số API ghi dữ liệu hiện cũng chưa có dependency xác thực |
| A-02 | Người học có tài khoản đang hoạt động | Chat, bài đầu vào, học liệu cá nhân, ngữ pháp, flashcard, luyện tập, tiến độ, phần thưởng và cài đặt |
| A-03 | Người vận hành | Cấu hình, migration, seed/import, kiểm tra dữ liệu, huấn luyện/đưa mô hình vào sử dụng bằng script |
| A-04 | Ollama/OpenAI | Sinh nội dung, phân tích/dịch; Ollama cung cấp embedding |
| A-05 | VOICEVOX, cơ chế Web Push, dịch vụ web nguồn | Tổng hợp tiếng nói, gửi nhắc học, tải nội dung URL hoặc phát video nguồn |

### 2.2. Yêu cầu chức năng

**Bảng 2.2. Danh mục FR và tình trạng triển khai.** Đây là yêu cầu được tái dựng từ hành vi có thật; chưa phải bản đặc tả đã được chủ nhiệm dự án phê duyệt.

| Mã | Yêu cầu | Trạng thái và bằng chứng |
|---|---|---|
| FR-01 | Đăng ký, đăng nhập, làm mới và kết thúc phiên | Đã triển khai: `api/auth.py`, `services/auth_sessions.py` |
| FR-02 | Xem/sửa hồ sơ, xuất dữ liệu, đặt lại tiến độ, xóa tài khoản | Đã triển khai: `api/auth.py`, `services/personal_export.py` |
| FR-03 | Đánh giá đầu vào và xác nhận cấp học | Đã triển khai: `api/placement.py`; legacy và assessment v2, phụ thuộc ngân hàng hợp lệ |
| FR-04 | Chat hỏi đáp, dịch theo ngữ cảnh và lưu lịch sử | Đã triển khai: `api/chat.py`; có nhánh trả lời theo dữ liệu, RAG, báo không chắc chắn |
| FR-05 | Quản lý hội thoại, thư mục, ghim và góp ý câu trả lời | Đã triển khai: `api/chat_conversations.py`, `api/chat_feedback.py` |
| FR-06 | Phân tích ngữ pháp, ước lượng JLPT của văn bản, dịch | Đã triển khai: `api/analysis.py`; không đồng nhất với đánh giá năng lực người học FR-03 |
| FR-07 | Học bài ngữ pháp và cập nhật trạng thái học | Đã triển khai: `api/grammar_lessons.py` |
| FR-08 | Luyện ngữ pháp, sinh bộ bài, lưu/xóa/đổi tên bộ | Đã triển khai: `api/grammar_practice.py`; nội dung AI cần kiểm tra chất lượng |
| FR-09 | Tạo, tải lên, trích xuất URL/file, tìm và quản lý thư viện | Đã triển khai: `api/library.py`, `services/document_access.py`; tách system/personal |
| FR-10 | Tra cứu Kanji/từ vựng/từ điển và xem nét chuẩn | Đã triển khai: `api/kanji.py`, `api/dictionary.py`; độ phủ tùy nguồn dữ liệu |
| FR-11 | Nhận dạng Kanji viết tay và gửi sửa nhận dạng | Đã triển khai: `api/kanji.py`, `services/kanji_recognition_service.py`, `backend/ml/` |
| FR-12 | Luyện viết theo chữ mục tiêu, chấm nét, lưu kết quả/báo chấm sai | Đã triển khai: `api/kanji_writing.py`; khác với nhận dạng chữ tự do |
| FR-13 | Lưu ghi chú và tiến độ học Kanji theo tài khoản | Đã triển khai: `api/kanji_notes.py`, `api/kanji_study.py` |
| FR-14 | Quản lý flashcard, hàng đợi ôn, Learn/Test, thống kê và import/export | Đã triển khai: `api/flashcards.py`; còn nhánh local và API legacy riêng |
| FR-15 | Tạo/import/chơi quiz và flashcard legacy | Có triển khai nhưng hạn chế: `api/game.py`, `services/game_service.py` dùng danh sách bộ nhớ toàn cục, không có phân tách tài khoản ở API này |
| FR-16 | Làm bài hằng ngày, xem lại, hoàn thành và nhận thưởng | Đã triển khai: `api/daily.py`, `services/daily_task_service.py` |
| FR-17 | Học nghe, nộp bài, lưu lịch sử, tạo từ thư viện/video và phụ đề | Đã triển khai: `api/listening.py`; cần audio/dịch vụ nguồn phù hợp |
| FR-18 | Xem tổng quan, lộ trình, kỹ năng, báo cáo và mục tiêu tuần | Đã triển khai: `api/learning.py`, `services/learning_progress.py` |
| FR-19 | Chơi minigame và ghi nhận học tập/xu | Đã triển khai: `shared-games/`, `api/minigame_learning.py`, `api/minigame_rewards.py` |
| FR-20 | Quản lý số dư, giao dịch, mua và trang bị giao diện/nền | Đã triển khai: `api/rewards.py`; không tìm thấy cổng thanh toán tiền thật |
| FR-21 | Cài nhắc học, thông báo và Web Push/nhắc cục bộ mobile | Đã triển khai: `api/reminders.py`, `api/notifications.py`, `api/push.py`, `mobile/src/features/reminders/`; push cần cấu hình |
| FR-22 | Mô phỏng phỏng vấn/công sở và xử lý CV | Đã triển khai trên web/backend: `api/internship.py`, `services/cv_service.py`, `frontend/src/pages/InternshipRoleplay.tsx`; không có màn tương ứng mobile |
| FR-23 | Hội thoại tình huống bằng giọng nói | Làm dở tích hợp: `api/voice.py`, `services/stt_service.py`, `mobile/src/screens/VoiceScreen.tsx`; thiếu `include_router(voice.router)` trong `app/main.py` |
| FR-24 | Chuyển ngôn ngữ giao diện Việt/Anh, cá nhân hóa chủ đề | Đã triển khai: thư mục i18n/theme của hai client và `User.ui_language` |

### 2.3. Yêu cầu phi chức năng

**Bảng 2.3. NFR và mức độ có bằng chứng.** Các mục chưa có ngưỡng nghiệm thu được đánh dấu để tránh suy diễn SLA.

| Mã | Yêu cầu | Hiện trạng |
|---|---|---|
| NFR-01 | Bảo vệ tài khoản và phiên | bcrypt, JWT HS256, refresh token lưu hash và xoay vòng; kiểm tra tài khoản hoạt động |
| NFR-02 | Cô lập dữ liệu người học | Lọc chủ sở hữu ở nhiều service; policy tài liệu dùng chung SQL/API/retrieval; API legacy và API ghi công khai còn ngoại lệ |
| NFR-03 | Kiểm soát đầu vào/tài nguyên | Pydantic, phân trang có giới hạn ở nhiều API; file thư viện 10 MiB, văn bản trích xuất 50.000 ký tự, trang URL 2 MiB |
| NFR-04 | Giới hạn độ trễ AI | Ngân sách thời gian/cache phân tích, timeout sinh nội dung và giới hạn prompt; SLA p95/p99 dưới tải: **[CẦN BỔ SUNG BS-02]** |
| NFR-05 | Tin cậy nội dung | Kiểm tra grounding/ngôn ngữ, nguồn trả lời, trạng thái phân tích một phần, góp ý nội dung/chấm Kanji; chưa bảo đảm mọi câu AI đúng |
| NFR-06 | Nhất quán khi gửi lại | Unique key, revision, hash payload, khóa hàng ở các luồng đánh giá/phần thưởng; cần kiểm thử đồng thời trên PostgreSQL |
| NFR-07 | Khả năng bảo trì và tái lập dữ liệu | Module service/repository, Alembic đến 0034, script setup/status và nhiều test; README có chỉ dẫn cũ |
| NFR-08 | Tương thích đa nền tảng/ngôn ngữ | React web, Expo Android/iOS, vi/en; một số khác biệt tính năng/giao diện đã ghi nhận |
| NFR-09 | Khả dụng, sao lưu và khôi phục | Có healthcheck và volume; RPO/RTO, backup restore, giám sát production: **[CẦN BỔ SUNG BS-03]** |
| NFR-10 | Quyền riêng tư và chi phí AI | Có local provider và giới hạn từng tác vụ; thời hạn lưu, xóa bản sao, đồng ý gửi dữ liệu ra ngoài, ngân sách tiền: **[CẦN BỔ SUNG BS-04]** |

## 3. Use case

### 3.1. Sơ đồ tổng quát

**Hình 3.1. Use case tổng quát của SenpaiAI.** Hình dùng flowchart với ranh giới hệ thống và các tác nhân bên ngoài; đường nét đứt từ người học đến voice chỉ luồng có mã nhưng chưa tích hợp đầy đủ. Các nhóm chức năng được phân rã ở Hình 3.2–3.6; tác nhân vận hành dùng công cụ kỹ thuật, không phải vai trò quản trị được cấp quyền trong ứng dụng.

![Hình 3.1. Use case tổng quát của SenpaiAI](diagrams/hinh-3-1.svg)

[SVG](diagrams/hinh-3-1.svg) · [PNG](diagrams/hinh-3-1.png) · [Mã Mermaid](diagrams/hinh-3-1.mmd)

<details>
<summary>Xem mã Mermaid của Hình 3.1</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
flowchart LR
  Guest["Khách"]
  Learner["Người học"]
  Operator["Người vận hành"]
  AI["Ollama hoặc OpenAI"]
  TTS["VOICEVOX"]
  subgraph SenpaiAI["Ranh giới hệ thống SenpaiAI"]
    Auth(["Đăng ký / đăng nhập"])
    Lookup(["Tra cứu công khai"])
    Placement(["Đánh giá đầu vào"])
    Chat(["Chat và quản lý hội thoại"])
    Grammar(["Phân tích / học / luyện ngữ pháp"])
    Library(["Quản lý tài liệu cá nhân"])
    Kanji(["Học / nhận dạng / luyện viết Kanji"])
    Study(["Flashcard / quiz / nghe"])
    Daily(["Bài hằng ngày / trò chơi / thưởng"])
    Progress(["Tiến độ / hồ sơ / nhắc học"])
    Interview(["Phỏng vấn trên web"])
    Voice(["Hội thoại giọng nói: chưa gắn router"])
    Setup(["Migration / seed / index / model"])
  end
  Guest --- Auth
  Guest --- Lookup
  Learner --- Auth
  Learner --- Lookup
  Learner --- Placement
  Learner --- Chat
  Learner --- Grammar
  Learner --- Library
  Learner --- Kanji
  Learner --- Study
  Learner --- Daily
  Learner --- Progress
  Learner --- Interview
  Learner -.-> Voice
  Chat --- AI
  Grammar --- AI
  Interview --- AI
  Study --- TTS
  Operator --- Setup
  %% Liên kết ẩn chỉ điều khiển bố cục, không phải quan hệ nghiệp vụ.
  Auth ~~~ Lookup ~~~ Placement ~~~ Chat
  Grammar ~~~ Library ~~~ Kanji ~~~ Study
  Daily ~~~ Progress ~~~ Interview ~~~ Voice
```

</details>

### 3.2. Biểu đồ use case chi tiết

Các biểu đồ chi tiết phân rã chức năng ở Hình 3.1. Đường nối tác nhân thể hiện tương tác; mũi tên `include` đi từ use case chính đến hành vi bắt buộc, `extend` đi từ hành vi bổ sung đến use case được mở rộng kèm điều kiện. Đăng nhập là tiền điều kiện của nghiệp vụ được bảo vệ, không được vẽ thành bước đăng nhập lại bắt buộc trong mỗi yêu cầu. Các nhãn `include`/`extend` trong flowchart là chú thích quan hệ UML.

**Hình 3.2. Use case chi tiết quản lý tài khoản và phiên.** Nguồn: `backend/app/api/auth.py`, `backend/app/core/auth.py`, `backend/app/services/auth_sessions.py`. Khách đăng ký/đăng nhập; refresh dùng refresh credential hợp lệ. Xuất/reset/xóa dữ liệu là các nghiệp vụ tài khoản độc lập, không tự xảy ra khi đăng xuất.

![Hình 3.2. Use case chi tiết quản lý tài khoản và phiên](diagrams/hinh-3-2.svg)

[SVG](diagrams/hinh-3-2.svg) · [PNG](diagrams/hinh-3-2.png) · [Mã Mermaid](diagrams/hinh-3-2.mmd)

<details>
<summary>Xem mã Mermaid của Hình 3.2</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
flowchart LR
  Guest["Khách"]
  Learner["Người học"]
  Client["Client web / Expo"]
  subgraph Account["SenpaiAI — tài khoản và phiên"]
    Register(["Đăng ký tài khoản"])
    Login(["Đăng nhập"])
    Verify(["Kiểm tra mật khẩu và tài khoản hoạt động"])
    Session(["Tạo phiên và phát access / refresh credential"])
    Refresh(["Làm mới phiên"])
    Rotate(["Kiểm tra và xoay refresh credential"])
    Logout(["Đăng xuất / thu hồi phiên"])
    Profile(["Xem / cập nhật hồ sơ"])
    Export(["Xuất dữ liệu cá nhân"])
    Reset(["Đặt lại tiến độ"])
    Delete(["Xóa tài khoản"])
  end
  Guest --- Register
  Guest --- Login
  Login -.->|include| Verify
  Login -.->|include| Session
  Client --- Refresh
  Refresh -.->|include| Rotate
  Learner --- Logout
  Learner --- Profile
  Learner --- Export
  Learner --- Reset
  Learner --- Delete
```

</details>

**Hình 3.3. Use case chi tiết hỏi đáp AI và quản lý hội thoại.** Nguồn: `api/chat.py`, `api/chat_conversations.py`, `api/chat_feedback.py`, `services/chat_*` trong `backend/app/`. Gọi LLM và tìm vector chỉ xảy ra khi nhánh xử lý cần đến; câu trả lời trực tiếp có thể dùng từ điển/quy tắc. Góp ý là nghiệp vụ tùy chọn thực hiện sau khi có lượt chat.

![Hình 3.3. Use case chi tiết hỏi đáp AI và quản lý hội thoại](diagrams/hinh-3-3.svg)

[SVG](diagrams/hinh-3-3.svg) · [PNG](diagrams/hinh-3-3.png) · [Mã Mermaid](diagrams/hinh-3-3.mmd)

<details>
<summary>Xem mã Mermaid của Hình 3.3</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
flowchart LR
  Learner["Người học"]
  Provider["Ollama / OpenAI"]
  subgraph Chat["SenpaiAI — hội thoại"]
    Ask(["Gửi câu hỏi học tiếng Nhật"])
    Prepare(["Chuẩn bị hội thoại thuộc tài khoản"])
    Intent(["Xác định ngôn ngữ và ý định"])
    Answer(["Chọn câu trả lời và kiểm tra chất lượng"])
    Save(["Lưu lượt chat và nguồn"])
    Vector(["Tìm học liệu vector system"])
    Generate(["Sinh câu trả lời bằng LLM"])
    Conversations(["Tạo / đổi tên / ghim / xóa hội thoại"])
    Folders(["Quản lý thư mục hội thoại"])
    History(["Xem / tìm lịch sử"])
    Feedback(["Gửi góp ý cho lượt trả lời"])
  end
  Learner --- Ask
  Learner --- Conversations
  Learner --- Folders
  Learner --- History
  Learner --- Feedback
  Ask -.->|include| Prepare
  Ask -.->|include| Intent
  Ask -.->|include| Answer
  Ask -.->|include| Save
  Vector -.->|extend: cần tìm vector| Answer
  Generate -.->|extend: nhánh cần sinh nội dung| Answer
  Provider --- Generate
```

</details>

**Hình 3.4. Use case chi tiết học và luyện ngữ pháp.** Nguồn: `api/grammar_lessons.py`, `api/grammar_practice.py`, `api/analysis.py`, `frontend/src/pages/GrammarLessons.tsx`. Trạng thái “đã học/đã thuộc” do người học chọn; mở chi tiết hoặc nghe ví dụ không tự cập nhật tiến độ. Bài kiểm tra nhanh liên kết sang luồng luyện tập, không phải bài thi tự động bắt buộc.

![Hình 3.4. Use case chi tiết học và luyện ngữ pháp](diagrams/hinh-3-4.svg)

[SVG](diagrams/hinh-3-4.svg) · [PNG](diagrams/hinh-3-4.png) · [Mã Mermaid](diagrams/hinh-3-4.mmd)

<details>
<summary>Xem mã Mermaid của Hình 3.4</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
flowchart LR
  Learner["Người học"]
  Speech["Giọng Nhật trên trình duyệt / thiết bị"]
  subgraph Grammar["SenpaiAI — ngữ pháp"]
    Catalog(["Xem danh mục bài theo cấp"])
    Filter(["Tìm kiếm / lọc / phân trang"])
    Read(["Đọc bài ngữ pháp"])
    Detail(["Xem cấu trúc, nghĩa, cách dùng và ví dụ"])
    Listen(["Nghe ví dụ tiếng Nhật"])
    Progress(["Đánh dấu chưa học / đã học / đã thuộc"])
    Quick(["Chuyển sang luyện tập theo mẫu"])
    Practice(["Tạo phiên và làm bài ngữ pháp"])
    Grade(["Chấm đáp án và lưu lượt luyện"])
    Generate(["Sinh / lưu bộ luyện bằng AI hoặc từ thư viện"])
    Analyze(["Phân tích câu tiếng Nhật"])
    Report(["Báo bản dịch chưa đúng"])
  end
  Learner --- Catalog
  Learner --- Read
  Learner --- Progress
  Learner --- Practice
  Learner --- Generate
  Learner --- Analyze
  Learner --- Report
  Filter -.->|extend: người học đổi bộ lọc| Catalog
  Read -.->|include| Detail
  Listen -.->|extend: có giọng Nhật và chọn nghe| Read
  Quick -.->|extend: chọn luyện mẫu này| Read
  Practice -.->|include| Grade
  Speech --- Listen
```

</details>

**Hình 3.5. Use case chi tiết thư viện và tạo bài nghe.** Nguồn: `api/library.py`, `services/document_access.py`, `services/library_extract.py`, `api/listening.py` trong `backend/app/`. Tài liệu hệ thống và tài liệu cá nhân có quyền sửa/xóa khác nhau. Nhập file và URL là các lựa chọn chuẩn bị nội dung, không phải hai bước luôn thực hiện cùng nhau.

![Hình 3.5. Use case chi tiết thư viện và tạo bài nghe](diagrams/hinh-3-5.svg)

[SVG](diagrams/hinh-3-5.svg) · [PNG](diagrams/hinh-3-5.png) · [Mã Mermaid](diagrams/hinh-3-5.mmd)

<details>
<summary>Xem mã Mermaid của Hình 3.5</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
flowchart LR
  Learner["Người học"]
  Source["Website / video nguồn"]
  TTS["VOICEVOX"]
  subgraph Library["SenpaiAI — học liệu và bài nghe"]
    Browse(["Xem / tìm tài liệu được phép"])
    Create(["Tạo tài liệu cá nhân"])
    File(["Trích xuất nội dung file"])
    URL(["Lấy nội dung URL công khai"])
    Edit(["Sửa / xóa tài liệu cá nhân sở hữu"])
    Draft(["Tạo bản nháp bài nghe từ tài liệu"])
    Video(["Tạo bài nghe từ video và phụ đề"])
    Review(["Duyệt / sửa đoạn lời thoại và lưu bài nghe"])
    Play(["Mở bài nghe / phát audio"])
    Audio(["Sinh audio cho bài nghe khi cần"])
    Exercise(["Làm bài nghe và xem kết quả"])
  end
  Learner --- Browse
  Learner --- Create
  Learner --- Edit
  Learner --- Draft
  Learner --- Video
  Learner --- Play
  Learner --- Exercise
  File -.->|extend: chọn nhập file| Create
  URL -.->|extend: chọn lấy URL| Create
  Source --- URL
  Source --- Video
  Draft -.->|include: khi lưu bản nháp đã duyệt| Review
  Video -.->|include| Review
  Audio -.->|extend: bài cần audio và chưa có file| Play
  TTS --- Audio
```

</details>

**Hình 3.6. Use case chi tiết luyện tập và phần thưởng.** Nguồn: `api/flashcards.py`, `services/flashcard_assessments.py`, `api/daily.py`, `api/minigame_rewards.py`, `api/rewards.py` trong `backend/app/`. Thưởng điểm bài hằng ngày, xu minigame và tiến độ flashcard là các cơ chế riêng; không vẽ việc học flashcard luôn được thưởng xu.

![Hình 3.6. Use case chi tiết luyện tập và phần thưởng](diagrams/hinh-3-6.svg)

[SVG](diagrams/hinh-3-6.svg) · [PNG](diagrams/hinh-3-6.png) · [Mã Mermaid](diagrams/hinh-3-6.mmd)

<details>
<summary>Xem mã Mermaid của Hình 3.6</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
flowchart LR
  Learner["Người học"]
  subgraph Practice["SenpaiAI — luyện tập và phần thưởng"]
    Deck(["Quản lý bộ thẻ cá nhân"])
    Assessment(["Học / kiểm tra flashcard"])
    Submit(["Nộp và chấm assessment trên server"])
    CardProgress(["Ghi kết quả và lịch ôn thẻ"])
    Daily(["Làm bài hằng ngày"])
    DailyAnswer(["Nộp đáp án từng mục"])
    Complete(["Hoàn thành bài hằng ngày"])
    Reward(["Ghi điểm thưởng và streak theo điều kiện"])
    Game(["Chơi minigame"])
    Round(["Kết thúc vòng và tính xu trong giới hạn"])
    Shop(["Mua theme / nền bằng số dư"])
    Equip(["Trang bị vật phẩm đã mở khóa"])
  end
  Learner --- Deck
  Learner --- Assessment
  Learner --- Daily
  Learner --- Complete
  Learner --- Game
  Learner --- Shop
  Learner --- Equip
  Assessment -.->|include| Submit
  Submit -.->|include| CardProgress
  Daily -.->|include| DailyAnswer
  Complete -.->|include| Reward
  Round -.->|extend: gửi kết quả vòng| Game
```

</details>

**Hình 3.7. Use case chi tiết đánh giá đầu vào.** Nguồn: `backend/app/api/placement.py`, `backend/app/services/placement_assessment_service.py`, `backend/app/services/placement_question_bank.py`. Hai chế độ adaptive/confirmation và luồng legacy được phân biệt trong đặc tả/API; hình tập trung nghiệp vụ v2. Xác nhận kết quả là use case riêng sau khi hoàn thành, không tự động diễn ra khi nộp bài. Đăng nhập là tiền điều kiện.

![Hình 3.7. Use case chi tiết đánh giá đầu vào](diagrams/hinh-3-7.svg)

[SVG](diagrams/hinh-3-7.svg) · [PNG](diagrams/hinh-3-7.png) · [Mã Mermaid](diagrams/hinh-3-7.mmd)

<details>
<summary>Xem mã Mermaid của Hình 3.7</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
flowchart LR
  Learner["Người học"]
  subgraph Placement["SenpaiAI — đánh giá đầu vào v2"]
    Availability(["Xem cấp và ngân hàng khả dụng"])
    Start(["Bắt đầu / tiếp tục lượt đánh giá"])
    Prepare(["Chuẩn bị câu hỏi và giới hạn thời gian"])
    Answer(["Gửi đáp án"])
    Check(["Kiểm tra chủ sở hữu, thời hạn và revision"])
    Submit(["Nộp lượt đánh giá"])
    Score(["Tổng hợp kết quả và bằng chứng kỹ năng"])
    Result(["Xem kết quả ước lượng"])
    Confirm(["Xác nhận kết quả hoàn thành mới nhất"])
    Abandon(["Bỏ dở lượt đang làm"])
    History(["Xem lịch sử đánh giá"])
  end
  Learner --- Availability
  Learner --- Start
  Learner --- Answer
  Learner --- Submit
  Learner --- Result
  Learner --- Confirm
  Learner --- Abandon
  Learner --- History
  Start -.->|include| Prepare
  Answer -.->|include| Check
  Submit -.->|include| Score
```

</details>

**Hình 3.8. Use case chi tiết tra cứu, nhận dạng và luyện viết Kanji.** Nguồn: `backend/app/api/kanji.py`, `backend/app/api/kanji_writing.py`, `backend/app/api/kanji_notes.py`, `backend/app/api/kanji_study.py`. Nhận dạng chữ chưa biết và chấm nét chữ mục tiêu là hai nghiệp vụ độc lập. Preview luyện viết không ghi attempt; gửi final hợp lệ mới lưu. Báo chấm sai yêu cầu xác nhận đồng ý, không đồng nhất với cơ chế lưu mẫu nhận dạng trong sample store.

![Hình 3.8. Use case chi tiết tra cứu, nhận dạng và luyện viết Kanji](diagrams/hinh-3-8.svg)

[SVG](diagrams/hinh-3-8.svg) · [PNG](diagrams/hinh-3-8.png) · [Mã Mermaid](diagrams/hinh-3-8.mmd)

<details>
<summary>Xem mã Mermaid của Hình 3.8</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
flowchart LR
  Guest["Khách / người tra cứu"]
  Learner["Người học đã đăng nhập"]
  subgraph Kanji["SenpaiAI — Kanji"]
    Lookup(["Tra cứu chữ, cách đọc, nghĩa và ví dụ"])
    Strokes(["Xem nét chuẩn KanjiVG"])
    Recognize(["Nhận dạng chữ viết tay chưa biết"])
    CNN(["Xử lý ảnh và trả ứng viên CNN"])
    Correction(["Gửi sửa kết quả nhận dạng"])
    Notes(["Lưu ghi chú Kanji cá nhân"])
    Progress(["Ghi nhận đã học chữ"])
    Evaluate(["Chấm chữ mục tiêu ở chế độ preview"])
    Geometry(["Đối chiếu hình học và thứ tự nét chuẩn"])
    Final(["Nộp final và lưu lượt luyện viết"])
    Report(["Báo chấm sai lượt đã lưu"])
    Consent(["Xác nhận đồng ý gửi báo cáo và dữ liệu nét"])
  end
  Guest --- Lookup
  Guest --- Strokes
  Guest --- Recognize
  Guest --- Correction
  Learner --- Notes
  Learner --- Progress
  Learner --- Evaluate
  Learner --- Final
  Learner --- Report
  Recognize -.->|include| CNN
  Evaluate -.->|include| Geometry
  Final -.->|include| Geometry
  Report -.->|include| Consent
```

</details>

Trong Hình 3.3–3.8, quan hệ `include` mô tả luồng thành công; kiểm tra đầu vào/quyền có thể dừng use case trước bước được bao gồm. Không dùng mũi tên use case để mô tả thứ tự thời gian; xem biểu đồ hoạt động và trình tự ở mục 4. Các handler tra cứu/nhận dạng công khai được giữ đúng quyền hiện tại, không suy diễn đã có cơ chế quản trị dữ liệu.

### 3.3. Đặc tả các use case chính

**Bảng 3.1. Đặc tả use case tài khoản và đánh giá đầu vào.** Luồng ngoại lệ dựa trên kiểm tra trong API/service; chi tiết hợp đồng nằm ở mục 8.

| Thành phần | UC-01 Đăng nhập và duy trì phiên | UC-02 Đánh giá đầu vào |
|---|---|---|
| Liên kết | FR-01 | FR-03 |
| Tác nhân | Người học | Người học |
| Tiền điều kiện | Có tài khoản đang hoạt động | Đã xác thực; có ngân hàng đủ điều kiện cho chế độ/cấp |
| Luồng chính | Gửi email/mật khẩu → kiểm tra hash → tạo AuthSession → trả access/refresh → client gắn Bearer → refresh xoay bí mật khi cần | Đọc levels/status → chọn adaptive/confirmation hoặc legacy → tạo attempt → nhận câu hỏi → gửi answer/revision → submit → xem kết quả → confirm |
| Ngoại lệ | Sai thông tin 401; tài khoản không hoạt động; refresh hết hạn/đã dùng lại; mất mạng khi gia hạn | Thiếu dữ liệu; attempt không thuộc người dùng; hết hạn; revision cũ; chưa đủ điều kiện nộp/xác nhận |
| Hậu điều kiện | Phiên có thể được thu hồi khi logout; không lưu mật khẩu thuần | Kết quả và bằng chứng lưu theo attempt; cấp học cập nhật theo luồng xác nhận hợp lệ |

**Bảng 3.2. Đặc tả use case hỏi đáp và thư viện.** Trả lời dự phòng theo học liệu vẫn là kết quả hợp lệ khi mô hình không khả dụng.

| Thành phần | UC-03 Chat tiếng Nhật | UC-04 Nhập tài liệu cá nhân |
|---|---|---|
| Liên kết | FR-04, FR-05 | FR-09 |
| Tiền điều kiện | Tài khoản hoạt động; hội thoại hiện có phải thuộc tài khoản và đúng mode | Tài khoản hoạt động; file/URL/nội dung phù hợp giới hạn |
| Luồng chính | Chuẩn bị hội thoại → xác định ngôn ngữ/ý định → ưu tiên câu trả lời và nguồn đã kiểm tra → tìm học liệu nếu cần → gọi LLM nếu phù hợp → kiểm tra đầu ra → lưu lượt chat → trả nguồn | Parse file hoặc fetch URL → xem/sửa kết quả → tạo tài liệu personal → cập nhật index → hiển thị trong thư viện |
| Ngoại lệ | Hội thoại không tồn tại 404/sai mode 409; không đủ căn cứ thì báo không chắc chắn; lỗi xử lý ngoài nhánh dự phòng trả 503 | URL nội bộ bị chặn, định dạng không hỗ trợ, quá dung lượng, timeout, không có quyền sửa/xóa tài liệu system hoặc của người khác |
| Hậu điều kiện | Lượt hỏi/đáp gắn tài khoản và hội thoại; nguồn trống nếu không có căn cứ | Tài liệu thuộc chủ sở hữu; SQL/index cần được kiểm tra nhất quán nếu lỗi ghi index |

**Bảng 3.3. Đặc tả use case luyện tập.** Các phiên đánh giá lưu bằng chứng và kiểm soát gửi lại theo cơ chế riêng từng module.

| Thành phần | UC-05 Luyện viết Kanji | UC-06 Học và kiểm tra flashcard | UC-07 Bài hằng ngày |
|---|---|---|---|
| Liên kết | FR-12 | FR-14 | FR-16, FR-20 |
| Tiền điều kiện | Chữ có template; đăng nhập khi chấm qua API | Bộ thẻ thuộc tài khoản; đủ thẻ cho chế độ | Đăng nhập; có nội dung có thể chọn |
| Luồng chính | Chọn chữ/chế độ/độ nghiêm → vẽ → evaluate preview → gửi final kèm attempt_id → xem điểm và lỗi nét → tùy chọn báo chấm sai có xác nhận | Tạo/import bộ → học/ôn → tạo assessment → trả lời → submit → xem kết quả/thống kê | Lấy today → làm từng mục → server chấm → complete → ghi thưởng/streak → xem lại |
| Ngoại lệ | Chữ không hỗ trợ, nét suy biến, quá số điểm; final thiếu ID; cùng ID khác payload; báo cáo chưa đồng ý | Không sở hữu bộ, request_key trùng nội dung khác, assessment đã kết thúc, câu trả lời không hợp lệ | Thiếu dữ liệu, mục không thuộc bài, chưa trả lời hết, nộp lại; không được cấp thưởng lặp |
| Hậu điều kiện | Preview không lưu; final hợp lệ lưu attempt; báo chấm sai lưu strokes/result có đồng ý | Tiến độ/kết quả gắn người dùng; request lặp không tạo kết quả trùng theo hợp đồng | Trạng thái bài và điểm thưởng được ghi nhận; lịch sử xem lại có sẵn |

**Bảng 3.4. Đặc tả use case nghe và phỏng vấn.** Phạm vi mobile không bao gồm mô phỏng phỏng vấn.

| Thành phần | UC-08 Luyện nghe | UC-09 Mô phỏng phỏng vấn |
|---|---|---|
| Liên kết | FR-17 | FR-22 |
| Tiền điều kiện | Bài nghe nhìn thấy được; đăng nhập để lấy audio/làm bài; dịch vụ audio khi cần sinh | Đăng nhập; chọn ngành/cấp/tình huống trên web |
| Luồng chính | Lọc bài → mở → lấy audio hoặc video nguồn → lấy exercises → gửi đáp án/phiên bản theo hợp đồng → server chấm → lưu attempt | Chọn kịch bản hoặc cung cấp CV → tạo session → trả lời từng lượt → service đánh giá → hiển thị điểm/góp ý/kết quả |
| Ngoại lệ | Bài chưa công bố/không sở hữu; audio chưa sẵn sàng; video ngoài không mở được; đầu vào sai | CV không đọc được; session không thuộc người dùng; đầu vào/lượt sai; mô hình timeout hoặc trả kết quả không hợp lệ |
| Hậu điều kiện | ListeningAttempt lưu điểm, chi tiết, thời lượng | InternshipSession lưu turns_data, điểm và feedback; không suy ra chứng chỉ năng lực chính thức |

**Bảng 3.5. Đặc tả học bài và nhận dạng Kanji.** Bổ sung hai luồng để đối chiếu Hình 3.4, 3.8 với các màn thực tế. Kết quả nhận dạng không được coi là chứng nhận người học viết đúng.

| Thành phần | UC-10 Học bài ngữ pháp | UC-11 Nhận dạng Kanji chưa biết |
|---|---|---|
| Liên kết | FR-07 | FR-11 |
| Tác nhân | Người học đăng nhập | Người tra cứu qua API công khai hiện có |
| Tiền điều kiện | Có bài học ở cấp/ngôn ngữ tương ứng; tài khoản hoạt động | Có ảnh/nét đúng hợp đồng; runtime nhận dạng khả dụng |
| Luồng chính | Tải danh mục → lọc/tìm → đọc chi tiết → tùy chọn nghe hoặc mở luyện mẫu → chủ động chọn trạng thái → server lưu → client cập nhật tiến độ | Vẽ chữ → gửi nhận dạng → kiểm tra ảnh/chuẩn hóa → suy luận và hậu xử lý → xem các ứng viên → chọn chữ để tra cứu |
| Ngoại lệ | Bài không tồn tại 404; lỗi tải/lưu; không có giọng Nhật thì không phát âm; thao tác đọc không tự ghi đã thuộc | Ảnh rỗng/hỏng, chữ ngoài phạm vi nhãn, runtime/model chưa sẵn sàng, độ tin cậy thấp; không chọn bừa một chữ làm kết quả chắc chắn |
| Hậu điều kiện | studied/mastered được ghi; not_started xóa progress; lỗi lưu không được hiển thị như thành công | Trả ứng viên và thông tin trạng thái theo response; mẫu có thể được lưu theo nhánh service, cần kiểm tra chính sách dữ liệu BS-04 |

## 4. Quy trình và tương tác

**Hình 4.1. Activity diagram của chat có kiểm chứng.** Các nhánh dữ liệu cục bộ có thể kết thúc mà không gọi LLM.

![Hình 4.1. Activity diagram của chat có kiểm chứng](diagrams/hinh-4-1.svg)

[SVG](diagrams/hinh-4-1.svg) · [PNG](diagrams/hinh-4-1.png) · [Mã Mermaid](diagrams/hinh-4-1.mmd)

<details>
<summary>Xem mã Mermaid của Hình 4.1</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
flowchart TD
  A([Gửi câu hỏi]) --> B[Kiểm tra phiên và chủ sở hữu hội thoại]
  B --> C[Xác định ngôn ngữ và ý định]
  C --> D{Có câu trả lời trực tiếp phù hợp?}
  D -- Có --> E[Câu trả lời theo quy tắc hoặc học liệu]
  D -- Không --> F[Tìm nguồn đã kiểm tra / SQL / thư viện / vector system]
  F --> G{Đủ căn cứ hoặc là yêu cầu dịch?}
  G -- Không --> H[Thông báo chưa chắc chắn]
  G -- Có --> I[Tạo prompt và gọi mô hình]
  I --> J{Đầu ra đạt kiểm tra?}
  J -- Có --> K[Làm sạch câu trả lời]
  J -- Không hoặc lỗi --> L[Fallback đã kiểm tra hoặc chưa chắc chắn]
  E --> M[Lưu lịch sử và trả kết quả]
  H --> M
  K --> M
  L --> M
  M --> N([Kết thúc])
```

</details>

**Hình 4.2. Sequence diagram của một lượt chat cần sinh câu trả lời.** `api/chat.py` chỉ truy xuất vector các ID tài liệu system ở nhánh này; không mặc định gửi toàn bộ thư viện cá nhân.

![Hình 4.2. Sequence diagram của một lượt chat cần sinh câu trả lời](diagrams/hinh-4-2.svg)

[SVG](diagrams/hinh-4-2.svg) · [PNG](diagrams/hinh-4-2.png) · [Mã Mermaid](diagrams/hinh-4-2.mmd)

<details>
<summary>Xem mã Mermaid của Hình 4.2</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
sequenceDiagram
  actor U as Người học
  participant C as Web / Expo
  participant A as Chat API
  participant DB as SQLAlchemy / PostgreSQL
  participant V as JSON vector + NumPy
  participant L as JapaneseLearningService
  participant M as Ollama / OpenAI
  U->>C: Nhập câu hỏi
  C->>A: POST /chat/message + Bearer
  A->>DB: Kiểm tra phiên, hội thoại, lịch sử
  A->>DB: Tìm học liệu và ID system
  opt Cần tìm vector
    A->>V: Tìm với phạm vi và bộ lọc
    V-->>A: Nội dung và độ tương tự
  end
  A->>L: Câu hỏi + evidence + lịch sử cần thiết
  L->>M: Prompt có giới hạn
  M-->>L: Đầu ra hoặc lỗi
  L-->>A: Câu trả lời / lỗi có xử lý
  A->>A: Kiểm chứng, fallback, làm sạch
  A->>DB: Ghi ChatHistory, cập nhật hội thoại
  A-->>C: ChatResponse
  C-->>U: Câu trả lời và nguồn
```

</details>

**Hình 4.3. Activity diagram của đánh giá đầu vào.** Cấp có thể chọn phụ thuộc ngân hàng, không chỉ phụ thuộc danh sách N5–N1 trong giao diện.

![Hình 4.3. Activity diagram của đánh giá đầu vào](diagrams/hinh-4-3.svg)

[SVG](diagrams/hinh-4-3.svg) · [PNG](diagrams/hinh-4-3.png) · [Mã Mermaid](diagrams/hinh-4-3.mmd)

<details>
<summary>Xem mã Mermaid của Hình 4.3</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
flowchart TD
  A([Mở đánh giá]) --> B[Lấy trạng thái và cấp khả dụng]
  B --> C{Ngân hàng đáp ứng?}
  C -- Không --> D[Thông báo thiếu dữ liệu]
  C -- Có --> E[Tạo hoặc tiếp tục attempt]
  E --> F[Hiển thị câu hỏi]
  F --> G[Gửi đáp án và revision]
  G --> H{Hết hạn hoặc xung đột?}
  H -- Có --> I[Tải lại trạng thái / xử lý hết hạn]
  H -- Không --> J{Đủ điều kiện nộp?}
  J -- Chưa --> F
  J -- Đủ --> K[Nộp và tính kết quả]
  K --> L[Người học xem và xác nhận]
  L --> M[Cập nhật hồ sơ cấp học]
  D --> N([Kết thúc])
  I --> N
  M --> N
```

</details>

**Hình 4.4. Sequence diagram chấm và lưu luyện viết Kanji.** Chấm theo template hình học là phần chính; cảnh báo nhận dạng CNN là tùy chọn.

![Hình 4.4. Sequence diagram chấm và lưu luyện viết Kanji](diagrams/hinh-4-4.svg)

[SVG](diagrams/hinh-4-4.svg) · [PNG](diagrams/hinh-4-4.png) · [Mã Mermaid](diagrams/hinh-4-4.mmd)

<details>
<summary>Xem mã Mermaid của Hình 4.4</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
sequenceDiagram
  actor U as Người học
  participant C as Canvas
  participant A as Kanji Writing API
  participant T as Template / Geometry
  participant DB as CSDL
  C->>A: GET /kanji-writing/template/{kanji}
  A->>T: Lấy nét chuẩn
  T-->>C: Template và nguồn
  U->>C: Vẽ các nét
  C->>A: POST /evaluate, final=false
  A->>T: Kiểm tra và chấm
  T-->>A: Điểm và nhận xét
  A-->>C: Kết quả chưa lưu
  U->>C: Nộp kết quả
  C->>A: POST /evaluate, final=true, attempt_id
  A->>DB: Kiểm tra khóa và digest
  alt ID mới và hợp lệ
    A->>T: Chấm chữ
    A->>DB: Lưu KanjiWritingAttempt
    A-->>C: Kết quả đã lưu
  else Cùng ID khác dữ liệu
    A-->>C: 409
  else Cùng ID cùng dữ liệu
    A-->>C: Kết quả đã có
  end
```

</details>

**Hình 4.5. Sequence diagram hoàn thành bài hằng ngày và nhận thưởng.** Các ràng buộc unique/idempotency được dùng để hạn chế cấp điểm trùng.

![Hình 4.5. Sequence diagram hoàn thành bài hằng ngày và nhận thưởng](diagrams/hinh-4-5.svg)

[SVG](diagrams/hinh-4-5.svg) · [PNG](diagrams/hinh-4-5.png) · [Mã Mermaid](diagrams/hinh-4-5.mmd)

<details>
<summary>Xem mã Mermaid của Hình 4.5</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
sequenceDiagram
  actor U as Người học
  participant C as Client
  participant A as Daily API
  participant S as Daily / Reward Services
  participant DB as CSDL
  C->>A: GET /daily/today
  A->>S: Lấy hoặc tạo bài của ngày
  S->>DB: DailyTask và DailyTaskItem
  A-->>C: Bài hiện tại
  loop Mỗi mục
    U->>C: Trả lời
    C->>A: POST /daily/items/{id}/answer
    A->>S: Kiểm tra sở hữu, chấm và ghi đáp án
    S->>DB: Cập nhật mục và lịch sử học
    A-->>C: Phản hồi chấm
  end
  C->>A: POST /daily/complete
  A->>S: Kiểm tra đủ điều kiện, hoàn thành, thưởng
  S->>DB: Trạng thái, số dư, giao dịch, streak
  A-->>C: Kết quả và phần thưởng
```

</details>

### 4.1. Biểu đồ trình tự bổ sung

**Hình 4.6. Biểu đồ trình tự làm mới phiên đăng nhập.** Nguồn: `api/auth.py`, `services/auth_sessions.py`, `core/auth.py` trong `backend/app/`. Compare-and-swap so sánh hash refresh cũ rồi cập nhật hash mới; hai yêu cầu dùng cùng credential không đồng thời được chấp nhận. Sơ đồ không chứa giá trị credential.

![Hình 4.6. Biểu đồ trình tự làm mới phiên đăng nhập](diagrams/hinh-4-6.svg)

[SVG](diagrams/hinh-4-6.svg) · [PNG](diagrams/hinh-4-6.png) · [Mã Mermaid](diagrams/hinh-4-6.mmd)

<details>
<summary>Xem mã Mermaid của Hình 4.6</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
sequenceDiagram
  participant C as Client web / Expo
  participant A as Auth API
  participant S as auth_sessions
  participant DB as PostgreSQL
  C->>A: POST /auth/refresh với RefreshRequest
  A->>S: rotate_session(db, refresh credential)
  S->>DB: Tìm AuthSession theo sid
  DB-->>S: Phiên và thời hạn
  alt Không tồn tại, bị thu hồi hoặc hết hạn
    S-->>A: HTTPException 401 session_expired
    A-->>C: 401
  else Phiên còn hiệu lực
    S->>DB: Kiểm tra User đang hoạt động
    alt User không hợp lệ
      S-->>A: HTTPException 401 session_expired
      A-->>C: 401
    else User hợp lệ
      S->>DB: UPDATE hash nếu khớp hash cũ và chưa revoked
      alt Không cập nhật được bản ghi
        S->>DB: rollback
        S-->>A: HTTPException 401 refresh_token_reused
        A-->>C: 401
      else Cập nhật thành công
        S->>DB: commit
        S->>S: Tạo access token và refresh credential mới
        S-->>A: Token response
        A-->>C: Token mới và thông tin hết hạn
        C->>C: Cập nhật nơi lưu phiên của client
      end
    end
  end
```

</details>

**Hình 4.7. Biểu đồ trình tự đọc bài và lưu tiến độ học ngữ pháp.** Nguồn: `frontend/src/pages/GrammarLessons.tsx`, `backend/app/api/grammar_lessons.py`, ORM `GrammarLessonProgress`. Bỏ qua các yêu cầu hỗ trợ không ảnh hưởng nghiệp vụ như prefetch bài kế tiếp. Phía web cập nhật cache và đóng chi tiết sau khi lưu thành công; lỗi lưu giữ màn hình để người học xử lý.

![Hình 4.7. Biểu đồ trình tự đọc bài và lưu tiến độ học ngữ pháp](diagrams/hinh-4-7.svg)

[SVG](diagrams/hinh-4-7.svg) · [PNG](diagrams/hinh-4-7.png) · [Mã Mermaid](diagrams/hinh-4-7.mmd)

<details>
<summary>Xem mã Mermaid của Hình 4.7</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
sequenceDiagram
  actor U as Người học
  participant C as GrammarLessons / React Query
  participant A as Grammar Lessons API
  participant DB as PostgreSQL
  U->>C: Mở Học ngữ pháp
  loop Mỗi cấp trong grammarLevels
    C->>A: GET /grammar-lessons?level=... và language
    A->>DB: Outer join bài học với tiến độ của user
    DB-->>A: Bài học và tiến độ nếu có
    A-->>C: items đã bản địa hóa
  end
  C->>C: Lọc, tìm và phân trang danh mục
  U->>C: Chọn bài học
  C->>A: GET /grammar-lessons/{lesson_id}
  A->>DB: Bài, tiến độ và câu luyện liên quan
  A-->>C: Chi tiết và trạng thái
  U->>C: Chọn trạng thái học
  C->>A: PUT /grammar-lessons/{lesson_id}/progress
  A->>A: Xác thực user và validate status
  alt Bài học không tồn tại
    A-->>C: 404 grammar_lesson_not_found
    C-->>U: Hiển thị lỗi, giữ chi tiết
  else Bài học tồn tại
    A->>DB: Khóa user và đọc progress theo khóa ghép
    alt status là not_started
      A->>DB: Xóa progress nếu đang có
    else status là studied hoặc mastered
      A->>DB: Tạo hoặc cập nhật progress và updated_at
    end
    A->>DB: commit
    A-->>C: lesson_id và status đã lưu
    C->>C: Cập nhật / invalidate cache liên quan
    C-->>U: Đóng chi tiết, cập nhật thẻ và tiến độ
  end
```

</details>

### 4.2. Biểu đồ hoạt động học ngữ pháp

**Hình 4.8. Biểu đồ hoạt động xem bài và cập nhật trạng thái ngữ pháp.** Nguồn: `frontend/src/pages/GrammarLessons.tsx`, `backend/app/api/grammar_lessons.py`. Các vùng biểu diễn phần việc của người học, client và backend. Lỗi mạng hoặc validation không được xem là đã lưu tiến độ; tính năng nghe phụ thuộc giọng Nhật sẵn có.

![Hình 4.8. Biểu đồ hoạt động xem bài và cập nhật trạng thái ngữ pháp](diagrams/hinh-4-8.svg)

[SVG](diagrams/hinh-4-8.svg) · [PNG](diagrams/hinh-4-8.png) · [Mã Mermaid](diagrams/hinh-4-8.mmd)

<details>
<summary>Xem mã Mermaid của Hình 4.8</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
flowchart TD
  subgraph Learner["Người học"]
    Start(["Mở Học ngữ pháp"])
    Choose["Chọn bài / bộ lọc"]
    Read["Đọc cấu trúc, nghĩa và ví dụ"]
    Decision{"Chọn thao tác?"}
    Mark["Chọn chưa học / đã học / đã thuộc"]
    Finish(["Kết thúc tương tác"])
  end
  subgraph Client["Web client"]
    Load["Tải danh mục theo cấp và ngôn ngữ"]
    List["Lọc / tìm kiếm / phân trang"]
    Detail["Tải chi tiết bài"]
    Speech{"Có giọng Nhật?"}
    Speak["Đọc ví dụ bằng SpeechSynthesis"]
    NoVoice["Thông báo không có giọng / vô hiệu nút nghe"]
    Send["Gửi PUT cập nhật tiến độ"]
    Error["Hiển thị lỗi và cho thử lại"]
    Refresh["Cập nhật cache và đóng chi tiết"]
  end
  subgraph Server["Backend và CSDL"]
    Check{"User, bài và status hợp lệ?"}
    Reset["Xóa progress nếu chọn not_started"]
    Upsert["Tạo / cập nhật studied hoặc mastered"]
    Mode{"Trạng thái yêu cầu?"}
    Commit["Commit và trả trạng thái"]
  end
  Start --> Load
  Load --> List
  List --> Choose
  Choose --> Detail
  Detail --> Read
  Read --> Decision
  Decision -- "Đóng" --> Finish
  Decision -- "Đổi bài / bộ lọc" --> List
  Decision -- "Nghe" --> Speech
  Speech -- "Có" --> Speak
  Speech -- "Không" --> NoVoice
  Speak --> Decision
  NoVoice --> Decision
  Decision -- "Đánh dấu tiến độ" --> Mark
  Mark --> Send
  Send --> Check
  Check -- "Không hoặc lỗi xử lý" --> Error
  Send -- "Lỗi mạng" --> Error
  Error --> Decision
  Check -- "Có" --> Mode
  Mode -- "not_started" --> Reset
  Mode -- "studied / mastered" --> Upsert
  Reset --> Commit
  Upsert --> Commit
  Commit --> Refresh
  Refresh --> List
```

</details>

### 4.3. Biểu đồ trạng thái

**Hình 4.9. Biểu đồ trạng thái tiến độ một bài ngữ pháp của một người học.** Nguồn: `api/grammar_lessons.py`, `GrammarLessonProgress` trong `models/database.py` của backend. `not_started` là trạng thái suy ra khi không có dòng progress; DB chỉ lưu `studied` hoặc `mastered`. Người học được chọn trực tiếp và đổi ngược trạng thái; không có luật bắt buộc phải đạt điểm kiểm tra mới được đánh dấu thuộc.

![Hình 4.9. Biểu đồ trạng thái tiến độ một bài ngữ pháp của một người học](diagrams/hinh-4-9.svg)

[SVG](diagrams/hinh-4-9.svg) · [PNG](diagrams/hinh-4-9.png) · [Mã Mermaid](diagrams/hinh-4-9.mmd)

<details>
<summary>Xem mã Mermaid của Hình 4.9</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
stateDiagram-v2
  state "Chưa học: not_started" as NotStarted
  state "Đã học: studied" as Studied
  state "Đã thuộc: mastered" as Mastered
  [*] --> NotStarted: Chưa có progress
  NotStarted --> Studied: PUT studied / tạo progress
  NotStarted --> Mastered: PUT mastered / tạo progress
  Studied --> Mastered: PUT mastered / cập nhật
  Mastered --> Studied: PUT studied / cập nhật
  Studied --> NotStarted: PUT not_started / xóa progress
  Mastered --> NotStarted: PUT not_started / xóa progress
  NotStarted --> NotStarted: PUT not_started / không tạo dòng
  Studied --> Studied: PUT studied / cập nhật thời điểm
  Mastered --> Mastered: PUT mastered / cập nhật thời điểm
```

</details>

**Hình 4.10. Biểu đồ trạng thái đánh giá đầu vào v2.** Nguồn: `api/placement.py`, `services/placement_assessment_service.py`. Trạng thái cột `status` gồm `in_progress`, `completed`, `abandoned`; hết hạn gọi `finalize` với lý do `expired` rồi chuyển sang `completed`, không có trạng thái DB `expired`. “Đã xác nhận” được suy ra từ `confirmed_at`, không phải giá trị thứ tư của `status`. Chỉ kết quả hoàn thành mới nhất được xác nhận; việc cập nhật cấp cần thỏa điều kiện trong handler confirm.

![Hình 4.10. Biểu đồ trạng thái đánh giá đầu vào v2](diagrams/hinh-4-10.svg)

[SVG](diagrams/hinh-4-10.svg) · [PNG](diagrams/hinh-4-10.png) · [Mã Mermaid](diagrams/hinh-4-10.mmd)

<details>
<summary>Xem mã Mermaid của Hình 4.10</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
stateDiagram-v2
  state "Đang làm: in_progress" as InProgress
  state "Bỏ dở: abandoned" as Abandoned
  state "Hoàn thành: completed" as Completed {
    state "Chưa xác nhận: confirmed_at rỗng" as Unconfirmed
    state "Đã xác nhận: confirmed_at có giá trị" as Confirmed
    [*] --> Unconfirmed
    Unconfirmed --> Confirmed: confirm hợp lệ / ghi confirmed_at
    Confirmed --> Confirmed: confirm lại / giữ kết quả
  }
  [*] --> InProgress: start_assessment hợp lệ
  InProgress --> InProgress: answers hợp lệ / cập nhật revision
  InProgress --> Completed: submit / finalize
  InProgress --> Completed: phát hiện hết hạn / finalize với reason expired
  InProgress --> Abandoned: abandon
  Abandoned --> [*]
  note right of Completed
    confirmed_at là thuộc tính bổ sung.
    Không có status confirmed hoặc expired.
    Khởi tạo lượt mới tạo một attempt khác.
  end note
```

</details>

**Hình 4.11. Biểu đồ trạng thái một phiên đánh giá flashcard.** Nguồn: `api/flashcards.py`, `services/flashcard_assessments.py`. DELETE assessment đang active đánh dấu `abandoned`, không xóa ngay dòng assessment. Submit lại cùng payload khi completed trả kết quả có sẵn; payload khác trả 409. Sơ đồ không thêm trạng thái “tạm dừng” hoặc “hết hạn” vì chưa có bằng chứng trong luồng này.

![Hình 4.11. Biểu đồ trạng thái một phiên đánh giá flashcard](diagrams/hinh-4-11.svg)

[SVG](diagrams/hinh-4-11.svg) · [PNG](diagrams/hinh-4-11.png) · [Mã Mermaid](diagrams/hinh-4-11.mmd)

<details>
<summary>Xem mã Mermaid của Hình 4.11</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
stateDiagram-v2
  state "Đang làm: active" as Active
  state "Hoàn thành: completed" as Completed
  state "Bỏ dở: abandoned" as Abandoned
  [*] --> Active: create hợp lệ / snapshot câu hỏi
  Active --> Completed: submit hợp lệ / chấm và ghi tiến độ
  Active --> Active: submit sai / từ chối, chưa hoàn thành
  Active --> Abandoned: DELETE assessment / đổi status
  Completed --> Completed: submit lại / cùng hash trả cũ, khác hash trả 409
  Abandoned --> Abandoned: submit / trả 409 closedSession
  note right of Completed
    Lưu submission_hash và result.
    Gửi lại không chấm và ghi kết quả lần nữa.
  end note
```

</details>

## 5. Kiến trúc hệ thống

**Hình 5.1. Kiến trúc logic tổng quát được tái dựng từ repo.** Hình mô tả kết nối chức năng, không phải bố trí container. Biểu đồ thành phần ở Hình 5.2 phân rã phần mềm; biểu đồ triển khai ở Hình 5.3 đặt phần mềm lên môi trường thực thi. Redis là service khai báo tùy chọn; voice chưa nối vào API chính nên không thể coi là luồng hoạt động hoàn chỉnh.

![Hình 5.1. Kiến trúc logic tổng quát được tái dựng từ repo](diagrams/hinh-5-1.svg)

[SVG](diagrams/hinh-5-1.svg) · [PNG](diagrams/hinh-5-1.png) · [Mã Mermaid](diagrams/hinh-5-1.mmd)

<details>
<summary>Xem mã Mermaid của Hình 5.1</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
flowchart TB
  Web[React / Vite web] --> API[FastAPI app.main:app]
  Mobile[Expo / React Native] --> API
  API --> Auth[Xác thực và dependency]
  Auth --> Routes[Router API]
  Routes --> Services[Service nghiệp vụ]
  Services --> Repo[Repository / SQLAlchemy]
  Repo --> PG[(PostgreSQL)]
  Services --> Vec[JSON vector / NumPy]
  Vec --> Embed[Ollama nomic-embed-text]
  Services --> LLM[Ollama Qwen / Gemma hoặc OpenAI]
  Services --> CNN[PyTorch CNN / KanjiVG]
  Services --> Audio[VOICEVOX / media audio]
  API --> Scheduler[APScheduler / Web Push]
  Scheduler --> PG
  Compose[Docker Compose] -. khai báo tùy chọn .-> Redis[(Redis)]
  Mobile -. gọi nhưng chưa được mount .-> Voice[voice.py / faster-whisper]
```

</details>

Backend là ứng dụng module hóa trong một tiến trình ứng dụng, không có bằng chứng tách microservice cho từng nghiệp vụ. Router gọi service, service gọi repository hoặc trực tiếp SQLAlchemy. Web và mobile dùng chung hợp đồng API, có lớp chuyển tiếp/xử lý phiên riêng. `shared-games/` cung cấp logic trò chơi dùng chung.

`backend/app/main.py` đăng ký phần lớn router cả dạng gốc và `/api`. Thư viện dùng hai router riêng `/library` và `/api/library`. Một số decorator Kanji đã chứa `/api` và còn được include với prefix `/api`, nên có alias `/api/api/...`; cần chuẩn hóa sau khi kiểm tra client. Không coi alias trùng là chức năng nghiệp vụ mới.

Compose khai báo Ollama, VOICEVOX, PostgreSQL, backend, frontend và Redis tùy chọn. Cổng host lần lượt gồm 11434, 50021 mặc định, 5432, 8000, 3000 và 6379. Có volume cho dữ liệu, mô hình, vector và media. Backend Dockerfile và Compose phục vụ môi trường phát triển; lệnh mặc định có tự pull model, migration, `populate_data.py` và `--reload`. README đã cảnh báo quy trình cũ và hướng dẫn `scripts/setup_data.py`/`data_status.py`. Không nên mô tả Compose này là hạ tầng production hoàn chỉnh.

Startup thực tế vừa cảnh báo dữ liệu qua `warn_data_state`, vừa gọi `Base.metadata.create_all` cho tập bảng không bị loại trừ, có tùy chọn đồng bộ ngữ pháp đóng gói, làm nóng từ điển/tokenizer và khởi động scheduler. Vì vậy nhận xét “startup tuyệt đối không ghi/seed” trong comment không mô tả đầy đủ toàn bộ lifecycle. Migration là cần thiết cho các bảng bị loại khỏi `create_all` và cho thay đổi cột/ràng buộc.

Domain, TLS/reverse proxy, cấu hình đa worker, lưu trữ phân tán và quy trình phát hành thật: **[CẦN BỔ SUNG BS-05]**. `main.py` ở gốc chỉ là mẫu PyCharm, không phải entrypoint FastAPI.

### 5.1. Biểu đồ thành phần

**Hình 5.2. Biểu đồ thành phần phần mềm SenpaiAI.** Nguồn: `backend/app/main.py`, các thư mục `api/`, `services/`, `models/`, `repositories/`, `frontend/src/`, `mobile/src/`, `shared-games/`. Mỗi ô là một thành phần hoặc nhóm module; mũi tên là phụ thuộc/gọi dịch vụ, không biểu diễn máy chủ hay quan hệ kế thừa. Các module backend thuộc cùng ứng dụng FastAPI; không suy diễn thành microservice độc lập.

![Hình 5.2. Biểu đồ thành phần phần mềm SenpaiAI](diagrams/hinh-5-2.svg)

[SVG](diagrams/hinh-5-2.svg) · [PNG](diagrams/hinh-5-2.png) · [Mã Mermaid](diagrams/hinh-5-2.mmd)

<details>
<summary>Xem mã Mermaid của Hình 5.2</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
flowchart TB
  subgraph Clients["Các thành phần client"]
    Web["Web React: pages / components / features"]
    Expo["Expo: route / screen / native features"]
    WebAPI["Web API adapter / session transport"]
    MobileAPI["Mobile API adapter / AuthProvider"]
    Shared["shared-games: logic và hợp đồng chung"]
    Web --> WebAPI
    Expo --> MobileAPI
    Web --> Shared
    Expo --> Shared
  end
  subgraph Backend["Ứng dụng backend FastAPI"]
    HTTP["app.main: middleware và đăng ký router"]
    Auth["core.auth / auth_sessions"]
    API["api: học tập / tài khoản / thư viện / game"]
    DTO["Pydantic DTO: models và API"]
    Business["Service nghiệp vụ: placement / grammar / daily / flashcard / listening"]
    AI["AI service: chat / LLM / grounding / grammar pipeline"]
    Kanji["Kanji service / template / CNN runtime"]
    Access["document_access: quyền tài liệu"]
    Persistence["SQLAlchemy ORM / repositories / SessionLocal"]
    Index["vector_db: file JSON và NumPy"]
    Reminder["Scheduler / reminder_service / Web Push"]
    Voice["voice.py / stt_service: chưa mount"]
    HTTP --> API
    API --> Auth
    API --> DTO
    API --> Business
    API --> AI
    API --> Kanji
    API --> Access
    Business --> Persistence
    AI --> Persistence
    AI --> Index
    Business --> Index
    Access --> Persistence
    Kanji --> Persistence
    HTTP --> Reminder
    Reminder --> Persistence
  end
  subgraph Dependencies["Kho dữ liệu và dịch vụ phụ thuộc"]
    SQL[("PostgreSQL")]
    Files[("File model / học liệu / vector / media")]
    Ollama["Ollama: chat và embedding"]
    OpenAI["OpenAI: provider tùy cấu hình"]
    TTS["VOICEVOX"]
    Push["Web Push service của subscription"]
  end
  WebAPI -->|"HTTP / JSON / multipart / file"| HTTP
  MobileAPI -->|"HTTP / JSON / multipart / file"| HTTP
  Persistence --> SQL
  Index --> Files
  Index --> Ollama
  Kanji --> Files
  AI --> Ollama
  AI --> OpenAI
  Business --> TTS
  Business --> Files
  Reminder --> Push
  MobileAPI -.->|"Client đã gọi, chưa có route được mount"| Voice
```

</details>

### 5.2. Biểu đồ triển khai

**Hình 5.3. Biểu đồ triển khai môi trường Docker Compose và client.** Nguồn: `docker-compose.yml`, Dockerfile hai ứng dụng, `frontend/vite.config.ts`, `mobile/app.config.ts`, `mobile/src/config/env.ts`. Ranh giới bên ngoài là các thiết bị/môi trường thực thi; ranh giới Docker host chứa container và volume. Đây là cấu hình phát triển trong repo, chưa phải hạ tầng production đã nghiệm thu. Không thể hiện mật khẩu, DSN có credential hoặc khóa dịch vụ.

![Hình 5.3. Biểu đồ triển khai môi trường Docker Compose và client](diagrams/hinh-5-3.svg)

[SVG](diagrams/hinh-5-3.svg) · [PNG](diagrams/hinh-5-3.png) · [Mã Mermaid](diagrams/hinh-5-3.mmd)

<details>
<summary>Xem mã Mermaid của Hình 5.3</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
flowchart TB
  subgraph BrowserDevice["Thiết bị người dùng — trình duyệt"]
    Browser["Web React trong browser"]
  end
  subgraph MobileDevice["Điện thoại Android / iOS"]
    App["Ứng dụng Expo / React Native"]
    Secure["SecureStore / bộ nhớ app"]
    App --> Secure
  end
  subgraph DevHost["Máy chạy ứng dụng — Docker host"]
    subgraph Network["Docker bridge: senpai-network"]
      Frontend["frontend container: Vite, cổng 3000"]
      Backend["backend container: Uvicorn app.main:app, cổng 8000"]
      Postgres["postgres container: PostgreSQL 15, cổng 5432"]
      Ollama["ollama container: cổng 11434, yêu cầu GPU NVIDIA trong Compose"]
      Voicevox["voicevox container: engine CPU, cổng 50021"]
      Redis["redis container: cổng 6379, khai báo tùy chọn"]
      Backend -->|"SQLAlchemy / psycopg2"| Postgres
      Backend -->|"HTTP chat / embeddings"| Ollama
      Backend -->|"HTTP audio_query / synthesis"| Voicevox
    end
    subgraph Storage["Lưu trữ trên Docker host"]
      PGVolume[("postgres_data")]
      OllamaVolume[("ollama_data")]
      VectorVolume[("chroma_data: vector JSON")]
      ModelVolume[("models_data")]
      MediaVolume[("media_data")]
      RedisVolume[("redis_data")]
      Source[("Bind mount mã frontend / backend")]
    end
    Postgres --- PGVolume
    Ollama --- OllamaVolume
    Backend --- VectorVolume
    Backend --- ModelVolume
    Backend --- MediaVolume
    Redis --- RedisVolume
    Frontend --- Source
    Backend --- Source
  end
  subgraph Optional["Ngoài Docker Compose / tùy chọn"]
    OpenAI["OpenAI API nếu chọn provider này"]
    Push["Dịch vụ Web Push"]
  end
  Metro["Tiến trình Metro / Expo dev server ngoài Compose"]
  Browser -->|"HTTP host:3000 / tải web bundle"| Frontend
  Browser -->|"HTTP host:8000 / API theo cấu hình"| Backend
  App -->|"HTTP địa chỉ backend có thể truy cập / API"| Backend
  Metro -.->|"Bundle cho Expo khi phát triển"| App
  Backend -.->|"HTTPS khi dùng provider OpenAI"| OpenAI
  Backend -.->|"Gửi push khi đã cấu hình"| Push
```

</details>

Backend trong container dùng hostname service của Docker để truy cập PostgreSQL/Ollama/VOICEVOX. Trình duyệt gọi API từ máy người dùng; điện thoại cần địa chỉ LAN hoặc endpoint có thể truy cập, không dùng `localhost` của máy backend. Vite còn có proxy `/api` đến backend khi dùng cách gọi tương đối. Redis được vẽ theo cấu hình Compose nhưng không nối thành cache nghiệp vụ vì chưa thấy code sử dụng trong luồng chính. Port VOICEVOX trên host có thể override; Docker network vẫn dùng 50021. CDN, load balancer, reverse proxy/TLS, cluster và hạ tầng store mobile chưa có bằng chứng triển khai: xem **BS-05**.

## 6. Thiết kế dữ liệu

### 6.1. Mô hình quan hệ

Nguồn chuẩn để mô tả cấu trúc là `backend/app/models/database.py`, đối chiếu `backend/alembic/versions/0001...0034`. Đây là schema trong mã, chưa phải schema xác nhận từ DB runtime. `database/init.sql` chủ yếu khởi tạo extension, enum và quyền; không phải toàn bộ DDL nghiệp vụ.

**Hình 6.1. ERD rút gọn theo nhóm nghiệp vụ.** Đường liền thể hiện FK khai báo trong ORM; sơ đồ không thêm FK cho các ID chỉ liên kết bằng logic.

![Hình 6.1. ERD rút gọn theo nhóm nghiệp vụ](diagrams/hinh-6-1.svg)

[SVG](diagrams/hinh-6-1.svg) · [PNG](diagrams/hinh-6-1.png) · [Mã Mermaid](diagrams/hinh-6-1.mmd)

<details>
<summary>Xem mã Mermaid của Hình 6.1</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
erDiagram
  users ||--o{ auth_sessions : user_id
  users ||--o{ chat_folders : user_id
  users ||--o{ chat_conversations : user_id
  chat_folders o|--o{ chat_conversations : folder_id
  users ||--o{ chat_history : user_id
  chat_history ||--o{ chat_answer_feedback : chat_history_id
  chat_conversations o|--o{ chat_answer_feedback : conversation_id
  users o|--o{ documents : user_id
  users ||--o{ placement_attempts : user_id
  placement_attempts ||--o{ placement_attempt_items : attempt_id
  placement_questions o|--o{ placement_attempt_items : question_id
  placement_stimuli o|--o{ placement_questions : stimulus_id
  users ||--o{ flashcard_decks : user_id
  flashcard_decks ||--o{ flashcard_cards : deck_id
  flashcard_cards ||--o{ flashcard_progress : card_id
  users ||--o{ flashcard_progress : user_id
  flashcard_decks ||--o{ flashcard_assessments : deck_id
  users ||--o{ daily_tasks : user_id
  daily_tasks ||--o{ daily_task_items : daily_task_id
  users ||--o{ point_transactions : user_id
  users ||--o| user_game_profiles : user_id
  users ||--o{ learning_sessions : user_id
  learning_sessions ||--o{ grammar_practice_attempts : learning_session_id
  grammar_rules ||--o| grammar_lessons : grammar_rule_id
  grammar_rules o|--o{ grammar_questions : grammar_rule_id
  grammar_questions o|--o{ grammar_practice_attempts : question_id
  grammar_lessons ||--o{ grammar_lesson_progress : lesson_id
  users ||--o{ grammar_lesson_progress : user_id
  documents o|--o{ listening_lessons : source_document_id
  listening_lessons ||--o{ listening_attempts : lesson_id
  users ||--o{ listening_attempts : user_id
  kanji ||--o{ kanji_readings : kanji_id
  kanji ||--o{ kanji_examples : kanji_id
  vocabulary ||--o{ vocabulary_kanji : vocabulary_id
  kanji ||--o{ vocabulary_kanji : kanji_id
  users ||--o{ kanji_writing_attempts : user_id
  users ||--o{ kanji_writing_reports : user_id
  users ||--o{ internship_sessions : user_id
```

</details>

`ChatHistory.conversation_id` là cột UUID có index nhưng không khai báo `ForeignKey` trong ORM; không vẽ như FK cưỡng chế. Tương tự, nhiều `source_id`, `attempt_key`, `question_ids` JSON và reference phần thưởng là liên kết logic. Bản thiết kế cần phân biệt với tính toàn vẹn do CSDL bảo đảm.

### 6.2. Dữ liệu ngoài CSDL quan hệ

**Bảng 6.1. Các kho dữ liệu bổ trợ.** Chúng không phải collection MongoDB và không thay thế bảng quan hệ.

| Kho | Cấu trúc quan sát được | Vai trò/giới hạn |
|---|---|---|
| Vector JSON | Record gồm `id`, `document_id`, `content`, `metadata`, `vector`; metadata có scope/user_id/title/type/JLPT/tags/source/chunk | `vector_db.py` dùng dictionary trong bộ nhớ và ghi file tạm rồi rename/replace; hiện tạo một record `_0` cho mỗi tài liệu |
| Học liệu đóng gói | JSON và dữ liệu nguồn dưới `backend/app/data/`, `backend/scripts/data/` | Ngữ pháp, Kanji, từ điển, placement và nội dung seed; độ phủ DB sau import cần đo riêng |
| Mô hình Kanji | `kanji_model.pt`, `label_map.json`, `deployment.json` và báo cáo huấn luyện/đánh giá | Manifest ghi 612 lớp N5/N4/N3; độ phủ lớp không phải độ chính xác nhận dạng |
| Audio/media | File do audio service tạo/cache; đường dẫn tham chiếu trong bài nghe | Phụ thuộc VOICEVOX và volume; không đưa nội dung âm thanh người dùng vào báo cáo |
| Client local | Web storage; mobile AsyncStorage/SecureStore; bộ quiz/flashcard local | Có dữ liệu chưa đồng bộ server; không suy diễn đồng bộ mọi loại dữ liệu |
| Mẫu nét và báo cáo | Có thư mục mẫu ML và báo cáo luyện viết | Cần kiểm tra quyền lưu/xóa và đồng ý sử dụng dữ liệu; không trích mẫu người thật |

Danh mục toàn bộ bảng/trường và ràng buộc được đặt ở Phụ lục A để giữ phần phân tích dễ đọc. Các cột JSON mới chỉ có kiểu SQL tổng quát; JSON schema nghiệp vụ đầy đủ, danh mục enum và quy tắc chuyển đổi phiên bản cho từng payload: **[CẦN BỔ SUNG BS-06]**.

## 7. Thiết kế lớp và module

**Hình 7.1. Quan hệ phụ thuộc các lớp/module tiêu biểu.** Nguồn: `backend/app/api/chat.py`, `backend/app/services/llm_service.py`, `backend/app/services/vector_db.py`, `backend/app/services/learning_history.py`. Hình dùng flowchart cho phụ thuộc module để không biến các module Python thành lớp giả. Ba biểu đồ lớp ORM riêng nằm ở Hình 7.2–7.4.

![Hình 7.1. Quan hệ phụ thuộc các lớp/module tiêu biểu](diagrams/hinh-7-1.svg)

[SVG](diagrams/hinh-7-1.svg) · [PNG](diagrams/hinh-7-1.png) · [Mã Mermaid](diagrams/hinh-7-1.mmd)

<details>
<summary>Xem mã Mermaid của Hình 7.1</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
flowchart LR
  Chat["Module api.chat"] -->|"chat_response"| Japanese["Lớp JapaneseLearningService"]
  Japanese -->|"provider Ollama"| Ollama["Lớp OllamaJapaneseLearningService"]
  Chat -->|"search_documents"| Vector["Lớp ChromaDBService"]
  Chat -->|"truy vấn và lưu"| Models["Module models.database / SQLAlchemy"]
  Learning["Module services.learning_progress"] -->|"tổng hợp bằng chứng"| Snapshot["Lớp LearningSnapshot"]
  Snapshot -->|"đọc dữ liệu"| Models
  Access["Module services.document_access"] -->|"lọc Document theo phạm vi"| Models
```

</details>

**Bảng 7.1. Phân chia trách nhiệm.** Đường dẫn đầy đủ của API và model nằm ở phụ lục.

| Module | Trách nhiệm | Liên kết chính |
|---|---|---|
| `core/` | Settings, engine/session, JWT/bcrypt, timezone và cấu hình nghiệp vụ | API/service dùng dependency và settings |
| `api/` | Validate request, xác thực, gọi nghiệp vụ, mã HTTP | Có DTO ngay trong file API và trong `models/` |
| `models/` | ORM và Pydantic DTO | `database.py`, `schemas.py`, `dictionary.py` |
| `repositories/` | Thao tác dữ liệu chuyên biệt | Không bắt buộc cho mọi service; nhiều luồng dùng SQLAlchemy trực tiếp |
| `services/chat_*` | Ý định, ngôn ngữ, căn cứ, prompt, chất lượng, lịch sử, budget | Chat API và Ollama service |
| `services/grammar_*` | Tokenizer/lexicon, phân tích có căn cứ, sinh/luyện/ngôn ngữ và bài học | Analysis, grammar practice/lessons |
| `services/kanji_*`, `ml/` | Template, hình học nét, từ điển, nhận dạng, mẫu và CNN | Kanji API và writing API |
| `services/exercise_*`, `learning_*`, `placement_*` | Chọn bài, lịch sử, tính chỉ số và đánh giá đầu vào | Daily, practice, learning, placement |
| Web `pages/components/features/services` | Điều hướng, UI, logic màn hình và giao tiếp API | Auth/session transport, React Query |
| Mobile `app/src/screens/src/features/src/api` | Expo route, màn native, logic và adapter | AuthProvider, SecureStore, notification providers |
| `shared-games/` | Hợp đồng và logic minigame dùng chung | Hai client và bộ test riêng |

**Bảng 7.2. Quy ước đọc các biểu đồ lớp.** Ký pháp này giúp phân biệt cấu trúc ORM, hành vi service và ràng buộc logic; không suy từ một đường nối rằng hệ thống tự động xóa/cascade nếu ORM không khai báo.

| Ký hiệu | Ý nghĩa trong báo cáo | Cách đối chiếu |
|---|---|---|
| Hộp có tên lớp và thuộc tính | Lớp ORM tồn tại, trình bày tập thuộc tính tiêu biểu | Đối chiếu tên/kiểu trường tại `models/database.py`; toàn bộ trường ở Phụ lục A |
| Dấu `+` trước thuộc tính | Thuộc tính công khai ở mức ký pháp lớp | Không có nghĩa trường được trả công khai qua API; hash/credential không được xuất trong DTO người dùng |
| `1`, `0..1`, `0..*` | Bội số liên kết dựa trên FK, nullable và unique trong ORM | Không suy thành lượng dữ liệu đang có |
| Đường liền có tên FK | Liên kết được khai báo bằng ForeignKey | Xem thêm ondelete và ràng buộc ở Phụ lục A |
| Đường phụ thuộc nét đứt, ghi logic | ID tham chiếu theo xử lý ứng dụng, chưa có FK trong ORM | Ví dụ `ChatHistory.conversation_id`; không đưa vào ERD như FK cưỡng chế |
| Khóa ghép user/lesson hoặc user/card | Một tiến độ trên mỗi cặp tài khoản và nội dung | Đối chiếu các cột primary_key, tránh tạo lớp/bảng tiến độ khác không có trong mã |

### 7.1. Biểu đồ lớp miền tài khoản và hội thoại

**Hình 7.2. Biểu đồ lớp tài khoản, phiên và hội thoại.** Nguồn: `backend/app/models/database.py`. Đây là các lớp ORM có thật, chỉ hiển thị thuộc tính tiêu biểu; không thêm phương thức nghiệp vụ giả vào entity. Đường liên kết có bội số phản ánh FK/unique trong ORM. Đường phụ thuộc nét đứt `ChatHistory` đến `ChatConversation` chỉ liên kết logic vì `conversation_id` chưa khai báo FK.

![Hình 7.2. Biểu đồ lớp tài khoản, phiên và hội thoại](diagrams/hinh-7-2.svg)

[SVG](diagrams/hinh-7-2.svg) · [PNG](diagrams/hinh-7-2.png) · [Mã Mermaid](diagrams/hinh-7-2.mmd)

<details>
<summary>Xem mã Mermaid của Hình 7.2</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
classDiagram
  class User {
    +Integer id
    +String email
    +String username
    +String hashed_password
    +Boolean is_active
    +String current_jlpt_level
    +String ui_language
  }
  class AuthSession {
    +String id
    +Integer user_id
    +String refresh_hash
    +DateTime expires_at
    +Boolean revoked
  }
  class ChatFolder {
    +Uuid id
    +Integer user_id
    +Text name
    +Integer sort_order
  }
  class ChatConversation {
    +Uuid id
    +Integer user_id
    +Uuid folder_id
    +Text title
    +Boolean title_is_auto
    +Boolean is_pinned
    +String mode
    +DateTime last_activity_at
  }
  class ChatHistory {
    +Integer id
    +Integer user_id
    +Uuid conversation_id
    +Text question
    +Text answer
    +JSON sources
    +DateTime created_at
  }
  class ChatAnswerFeedback {
    +Integer id
    +Integer user_id
    +Uuid conversation_id
    +Integer chat_history_id
    +String rating
    +String comment
  }
  User "1" -- "0..*" AuthSession : user_id
  User "1" -- "0..*" ChatFolder : user_id
  User "1" -- "0..*" ChatConversation : user_id
  ChatFolder "0..1" -- "0..*" ChatConversation : folder_id
  User "1" -- "0..*" ChatHistory : user_id
  User "1" -- "0..*" ChatAnswerFeedback : user_id
  ChatHistory "1" -- "0..*" ChatAnswerFeedback : chat_history_id
  ChatConversation "0..1" -- "0..*" ChatAnswerFeedback : conversation_id
  ChatHistory ..> ChatConversation : conversation_id logic
```

</details>

### 7.2. Biểu đồ lớp miền học và luyện ngữ pháp

**Hình 7.3. Biểu đồ lớp bài học, tiến độ và lượt luyện ngữ pháp.** Nguồn: `backend/app/models/database.py`, `backend/app/api/grammar_lessons.py`. `GrammarLesson.grammar_rule_id` là unique nên một rule có tối đa một lesson trong schema hiện tại. `GrammarLessonProgress` dùng khóa chính ghép user/lesson; không lưu dòng `not_started`. `GrammarPracticeAttempt` lưu đáp án và liên kết session, không đồng nhất với trạng thái tự đánh dấu bài học.

![Hình 7.3. Biểu đồ lớp bài học, tiến độ và lượt luyện ngữ pháp](diagrams/hinh-7-3.svg)

[SVG](diagrams/hinh-7-3.svg) · [PNG](diagrams/hinh-7-3.png) · [Mã Mermaid](diagrams/hinh-7-3.mmd)

<details>
<summary>Xem mã Mermaid của Hình 7.3</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
classDiagram
  class User {
    +Integer id
    +String current_jlpt_level
  }
  class GrammarRule {
    +Integer id
    +String rule_name
    +String japanese_pattern
    +Text meaning
    +String jlpt_level
  }
  class GrammarLesson {
    +Integer id
    +String source_key
    +Integer grammar_rule_id
    +String jlpt_level
    +Integer sort_order
    +Text formation
    +Text meaning
    +JSON examples
    +JSON common_errors
    +JSON comparisons
  }
  class GrammarLessonProgress {
    +Integer user_id
    +Integer lesson_id
    +String status
    +DateTime updated_at
  }
  class GrammarQuestion {
    +Integer id
    +Integer grammar_rule_id
    +Integer created_by_user_id
    +String jlpt_level
    +String question_type
    +Text prompt
    +JSON payload
    +JSON correct_answer
    +String source
    +Boolean is_active
  }
  class LearningSession {
    +Integer id
    +Integer user_id
    +String session_type
    +JSON practice_metadata
    +Integer questions_answered
    +Integer correct_answers
  }
  class GrammarPracticeAttempt {
    +Integer id
    +Integer user_id
    +Integer learning_session_id
    +Integer question_id
    +Integer grammar_rule_id
    +JSON user_answer
    +Boolean is_correct
    +Integer time_spent_ms
  }
  GrammarRule "1" -- "0..1" GrammarLesson : grammar_rule_id unique
  User "1" -- "0..*" GrammarLessonProgress : user_id trong PK
  GrammarLesson "1" -- "0..*" GrammarLessonProgress : lesson_id trong PK
  GrammarRule "0..1" -- "0..*" GrammarQuestion : grammar_rule_id
  User "0..1" -- "0..*" GrammarQuestion : created_by_user_id
  User "1" -- "0..*" LearningSession : user_id
  User "1" -- "0..*" GrammarPracticeAttempt : user_id
  LearningSession "1" -- "0..*" GrammarPracticeAttempt : learning_session_id
  GrammarQuestion "0..1" -- "0..*" GrammarPracticeAttempt : question_id
  GrammarRule "0..1" -- "0..*" GrammarPracticeAttempt : grammar_rule_id
```

</details>

### 7.3. Biểu đồ lớp miền flashcard

**Hình 7.4. Biểu đồ lớp bộ thẻ và đánh giá flashcard.** Nguồn: `backend/app/models/database.py`, `backend/app/services/flashcard_assessments.py`. `FlashcardProgress` dùng khóa chính ghép user/card. Assessment lưu snapshot câu hỏi và kết quả dưới dạng JSON; không tạo một bảng câu hỏi assessment giả định. `FlashcardSession` có kết quả tổng hợp nhưng không có FK trực tiếp deck/assessment trong ORM, nên không vẽ quan hệ cưỡng chế này.

![Hình 7.4. Biểu đồ lớp bộ thẻ và đánh giá flashcard](diagrams/hinh-7-4.svg)

[SVG](diagrams/hinh-7-4.svg) · [PNG](diagrams/hinh-7-4.png) · [Mã Mermaid](diagrams/hinh-7-4.mmd)

<details>
<summary>Xem mã Mermaid của Hình 7.4</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
classDiagram
  class User {
    +Integer id
  }
  class FlashcardDeck {
    +Integer id
    +Integer user_id
    +String title
    +String description
    +String jlpt_level
    +Boolean is_private
  }
  class FlashcardCard {
    +Integer id
    +Integer deck_id
    +Integer position
    +String front
    +String back
    +String reading
    +String fingerprint
  }
  class FlashcardProgress {
    +Integer user_id
    +Integer card_id
    +String state
    +Integer stage
    +DateTime due_at
    +Integer correct
    +Integer wrong
    +Boolean starred
  }
  class FlashcardAssessment {
    +String id
    +Integer user_id
    +Integer deck_id
    +String request_key
    +String payload_hash
    +String mode
    +String status
    +JSON questions
    +JSON result
    +String submission_hash
  }
  class FlashcardSession {
    +Integer id
    +Integer user_id
    +String request_key
    +String mode
    +Integer card_count
    +JSON results
  }
  class FlashcardTransfer {
    +Integer id
    +Integer user_id
    +String source_key
    +Integer deck_id
  }
  User "1" -- "0..*" FlashcardDeck : user_id
  FlashcardDeck "1" -- "0..*" FlashcardCard : deck_id
  User "1" -- "0..*" FlashcardProgress : user_id trong PK
  FlashcardCard "1" -- "0..*" FlashcardProgress : card_id trong PK
  User "1" -- "0..*" FlashcardAssessment : user_id
  FlashcardDeck "1" -- "0..*" FlashcardAssessment : deck_id
  User "1" -- "0..*" FlashcardSession : user_id
  User "1" -- "0..*" FlashcardTransfer : user_id
  FlashcardDeck "0..1" -- "0..*" FlashcardTransfer : deck_id
```

</details>

## 8. Thiết kế API

### 8.1. Quy ước và quyền truy cập

API dùng HTTP/JSON; upload dùng multipart; audio/export dùng response file hoặc luồng byte, không phải JSON thông thường. Bearer access token được truyền trong header Authorization. `get_current_active_user` kiểm tra JWT, user và session nếu token có `sid`. API refresh/logout nhận refresh credential trong body, không yêu cầu access token theo chữ ký handler.

Phụ lục B liệt kê method, endpoint, tham số, response model/khóa return quan sát được, lỗi trực tiếp và nguồn cho từng handler. Phụ lục C liệt kê DTO cùng kiểu/giới hạn khai báo. Với response tạo ở service mà API không có `response_model`, tham chiếu service là bằng chứng; không tự gán một response schema thống nhất. OpenAPI runtime và việc chuẩn hóa các response động: **[CẦN BỔ SUNG BS-07]**.

Một ngoại lệ cần lưu ý khi đọc mã lỗi: `/analysis/translate` tạo HTTPException 400 khi mã ngôn ngữ sai nhưng `except Exception` bên ngoài bắt lại và chuyển thành 500. Vì vậy bảng trích AST thể hiện cả 400 và 500 không bảo đảm 400 sẽ đến client ở nhánh này. `/rewards/dev/grant` còn bị chặn bởi `enable_dev_rewards` mặc định false; tài khoản đăng nhập không tự có quyền cấp điểm khi cờ tắt.

Quyền ghi trong danh mục là dependency quan sát được, không phải quyền đề xuất. Những handler không có dependency xác thực được ghi “không khai báo xác thực”; điều đó cần được kiểm tra trước khi public service. `learning.snapshot`, alias `Owner` của flashcards và `_current_user_dependency` của thư viện là dependency gián tiếp và vẫn được xác định là có xác thực.

**Bảng 8.1. Hợp đồng tiêu biểu đã đối chiếu.** Các trường không bắt buộc và giới hạn chi tiết được khai báo trong DTO ở Phụ lục C.

| Method/endpoint gốc | Quyền | Request chính | Response chính | Ngoại lệ có bằng chứng |
|---|---|---|---|---|
| POST `/auth/register` | Công khai | UserCreate: email, username, password | User, HTTP 201 | 400 trùng tài khoản/đầu vào nghiệp vụ; 422 validation; 500 |
| POST `/auth/login` | Công khai | UserLogin | Token: access_token, token_type, expires_in, refresh_token, refresh_expires_at | 401 thông tin sai; 400 không hoạt động |
| POST `/auth/refresh` | Refresh hợp lệ | refresh_token | Token mới | 401 `session_expired`, `refresh_token_reused` |
| POST `/chat/message` | Tài khoản hoạt động | ChatMessage: message, conversation_id, jlpt_level, response_language, context tùy chọn | answer, jlpt_level, grammar_points, translation, sources, response_time, conversation_id | 404 hội thoại; 409 mode; 503 `chat_generation_failed` |
| POST `/analysis/grammar` | Tài khoản hoạt động | text 1–6000, include_translation, response_language, stage | GrammarAnalysisResponse: trạng thái/căn cứ, từ vựng, mẫu, độ khó, nghĩa, timing | 422, 503, 500; có phản hồi partial |
| POST `/library/documents` | Tài khoản hoạt động | DocumentCreate | Document và quyền can_edit/can_delete, HTTP 201 | 422 validation; lỗi nghiệp vụ/index theo handler/service |
| POST `/placement/attempts` | Tài khoản hoạt động | language, mode, selected_level | AttemptResponse | Thiếu dữ liệu/chế độ/cấp không hợp lệ theo service |
| POST `/placement/attempts/{id}/answers` | Chủ attempt | question_key, answer, revision | AttemptResponse | 404 không thuộc user; xung đột/hết hạn theo assessment service |
| POST `/kanji-writing/evaluate` | Tài khoản hoạt động | kanji, strokes, final, mode, strictness, attempt_id, elapsed_seconds | Kết quả điểm, lỗi nét, trạng thái lưu từ handler | 404 chữ; 422 điểm/nét/ID; 409 trùng ID khác payload |
| POST `/flashcards/assessments/{key}/submit` | Chủ assessment | AssessmentSubmit | Kết quả server từ flashcard_assessments | Không sở hữu, xung đột hoặc đầu vào không hợp lệ theo service |
| POST `/daily/complete` | Chủ bài hôm nay | Không có body trong handler | Kết quả hoàn thành và thưởng | 404, 409 nếu chưa đủ điều kiện |
| POST `/kanji`, `/vocabulary` | Chưa có xác thực trong handler | KanjiCreate / VocabularyCreate | Kanji / Vocabulary, HTTP 201 | 422 validation; cần rà soát quyền ghi |

**Bảng 8.2. Nhóm mã HTTP.** Danh mục endpoint có thể còn lỗi được ném từ dependency/service; không đồng nhất tất cả lỗi thành 500.

| Mã | Ý nghĩa thực tế |
|---|---|
| 200/201/204 | Thành công / tạo mới / thành công không có body |
| 400 | Đầu vào nghiệp vụ không hợp lệ; tài khoản không hoạt động ở một số luồng |
| 401 | Token/phiên không hợp lệ, sai đăng nhập, refresh không dùng được |
| 403 | Dependency HTTPBearer có thể trả khi thiếu Bearer trong phiên bản FastAPI khai báo; cấm thao tác/tài nguyên hoặc nguồn URL từ chối |
| 404 | Không tìm thấy hoặc không nằm trong phạm vi sở hữu/hiển thị |
| 408/413/415 | Timeout tải nguồn / quá giới hạn / định dạng không hỗ trợ ở trích xuất tài liệu |
| 409 | Trạng thái/revision/idempotency xung đột hoặc chưa đủ điều kiện |
| 422 | Validation Pydantic hoặc dữ liệu nghiệp vụ bị từ chối |
| 429 | Giới hạn tác vụ tại các chức năng có thực thi giới hạn |
| 500/502/503 | Lỗi nội bộ / nguồn ngoài lỗi / tác vụ chưa xử lý được |

Không coi `/voice/*` là API hoạt động của `app.main:app` ở trạng thái hiện tại. Phụ lục vẫn ghi các handler này với nhãn chưa mount để phản ánh phần đã viết.

## 9. Thiết kế giao diện

**Bảng 9.1. Danh sách nhóm màn hình và điều hướng có thật.** Chi tiết route web được trích đầy đủ ở Phụ lục D; Expo route được thống kê cùng nguồn.

| Nhóm | Web | Mobile |
|---|---|---|
| Tài khoản | `/login` chứa luồng xác thực, `/profile`, `/settings` | `(auth)/login`, `(auth)/register`, personal/settings, export-data |
| Đầu vào | `/placement` và PlacementGate | placement, PlacementInvitation/Profile |
| Chat | `/chat`, `/chat/:conversationId`, sidebar thư mục | tab chat, conversation/[id], chat-folders |
| Ngữ pháp | `/grammar`, `/grammar/practice`, `/grammar/lessons`, `/:lessonId` | grammar, grammar-lesson/[id], grammar-progress |
| Thư viện | `/library` và dialog/editor trong màn | tab library, library-document/[id], library-editor |
| Kanji | `/kanji`, phạm vi tra cứu dùng chung | kanji, kanji/[character], kanji-write, kanji-quiz |
| Quiz/flashcard | `/quiz/*`, `/flashcard/*` | study/* với màn local/server |
| Hằng ngày | `/daily` | tab daily, daily-exercise |
| Nghe | `/listening`, `/listening/:id`, chức năng tạo bài trong UI | listening, listening/[id], listening-editor |
| Tiến độ | `/analytics`, `/profile` và thành phần lộ trình | learning, personal |
| Game/shop | `/games`, `/games/:gameId`, `/shop` | games/index, games/[game], theme-shop |
| Nhắc học | `/settings/reminders`, thành phần thông báo | reminder-settings, notifications, các provider nhắc cục bộ |
| Phỏng vấn | `/interview`; `/internship` chuyển hướng | Không có màn tương ứng |
| Voice | Không thấy route trang riêng trong App.tsx | voice, có UI nhưng API chưa mount |

**Hình 9.1. Sơ đồ điều hướng chính.** Đây là sơ đồ nhóm màn hình; các chức năng mở dialog không được giả thành route riêng.

![Hình 9.1. Sơ đồ điều hướng chính](diagrams/hinh-9-1.svg)

[SVG](diagrams/hinh-9-1.svg) · [PNG](diagrams/hinh-9-1.png) · [Mã Mermaid](diagrams/hinh-9-1.mmd)

<details>
<summary>Xem mã Mermaid của Hình 9.1</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
flowchart TD
  Start[Mở ứng dụng] --> Auth{Đã đăng nhập?}
  Auth -- Chưa --> Login[Đăng nhập / đăng ký]
  Login --> Gate[Kiểm tra thiết lập đầu vào]
  Auth -- Có --> Gate
  Gate --> Placement[Đánh giá / xác nhận cấp]
  Gate --> Home[Layout web / tab mobile]
  Placement --> Home
  Home --> Chat[Chat / hội thoại / thư mục]
  Home --> Practice[Luyện tập]
  Home --> Library[Thư viện / chi tiết / chỉnh sửa]
  Home --> Daily[Bài hằng ngày]
  Home --> Personal[Hồ sơ / tiến độ / cài đặt]
  Practice --> Grammar[Ngữ pháp / bài học / luyện]
  Practice --> Kanji[Kanji / viết / quiz]
  Practice --> Cards[Quiz / flashcard]
  Practice --> Listening[Nghe / tạo bài]
  Practice --> Games[Minigame]
  Home --> Shop[Cửa hàng giao diện]
  Home --> Interview[Phỏng vấn: web]
  Chat -.-> Voice[Voice: mobile, thiếu router backend]
```

</details>

Web bảo vệ toàn bộ cây màn chính theo trạng thái `useAuth`, không đồng nghĩa mọi API đều được bảo vệ. Mobile dùng Expo Router và AuthProvider; video nguồn mở ngoài ứng dụng theo tài liệu parity. File `PlaceholderScreen.tsx` tồn tại nhưng sự tồn tại của component không chứng minh tất cả màn đang là placeholder; phải xem route/screen gọi thực tế. Thiết kế UI được phê duyệt, ảnh chụp chuẩn, đánh giá khả dụng và accessibility trên thiết bị: **[CẦN BỔ SUNG BS-08]**.

## 10. Thiết kế phần AI

### 10.1. Dịch vụ và mô hình

**Bảng 10.1. Thành phần AI và tình trạng sử dụng.** Phải phân biệt cấu hình mặc định với model thực sự đang phục vụ.

| Thành phần | Thiết kế quan sát được | Giới hạn |
|---|---|---|
| LLM Ollama | Provider mặc định; Settings đặt `qwen2.5:3b`, Compose đặt `gemma:2b`; HTTP chat qua Ollama service | Hai cách khởi chạy có thể chọn model khác; môi trường có thể override; không gọi service trong lần khảo sát |
| OpenAI | Nhánh thay thế trong JapaneseLearningService, model `gpt-3.5-turbo` | Dependency OpenAI là tùy chọn; chưa xác nhận cài đặt/khả dụng; không bảo đảm giống nhánh Ollama |
| Embedding | `nomic-embed-text`, kỳ vọng vector 768 chiều | Timeout 1 giây trong vector service; fallback hash token/bigram không phải embedding ngữ nghĩa đã huấn luyện |
| CNN Kanji | PyTorch, model và nhãn có trong `backend/ml/models/`; manifest 612 lớp: N5 79, N4 166, N3 367 | Không suy ra độ chính xác từ số lớp; runtime/model được chọn cần kiểm tra |
| Ngữ pháp | Janome/morphology, lexicon, rule/grounding và AI bổ trợ qua grammar_pipeline | Có complete/partial; không bảo đảm bản dịch luôn được xác minh |
| STT | faster-whisper, cấu hình small/CPU mặc định, stt_service | Code voice chưa mount nên chưa phải tính năng API hoạt động |
| Audio | VOICEVOX cho tiếng Nhật; mobile expo-speech dùng giọng trên thiết bị | Cần engine/giọng sẵn có; không đồng nhất với chấm phát âm |
| Phỏng vấn/CV | internship_service, interview_evaluator, cv_service | Dữ liệu CV có thể nhạy cảm; điểm là đánh giá ứng dụng, chưa có bằng chứng chuẩn hóa nghề nghiệp |

### 10.2. Tạo prompt và truy xuất

Chat xác định ngôn ngữ từ yêu cầu và tùy chọn, nhận diện ý định, chỉ lấy lịch sử khi câu hỏi cần nối ngữ cảnh, ưu tiên từ điển/nguồn đã kiểm tra. Nếu thiếu nguồn, hệ thống tìm dữ liệu cục bộ/thư viện; nhánh vector trong chat giới hạn ID tài liệu `system`. Khi có căn cứ, evidence và prior turns được đưa qua `JapaneseLearningService`. `task_prompt` đặt hợp đồng theo loại câu hỏi, phân biệt dữ liệu với chỉ dẫn, yêu cầu không bịa nguồn và nêu không chắc chắn khi thiếu căn cứ.

Nhánh Ollama dùng `bounded_prompt`: giữ câu hỏi và system prompt, cắt phần ngữ cảnh tùy chọn theo ngân sách byte UTF-8, ưu tiên căn cứ hơn lịch sử. Đây là cận bảo thủ bằng byte, không phải tokenizer hay phép đo token chính xác. `measured_generation` ghi số token thực do Ollama trả cùng thời gian và thông tin tài nguyên. Cấu hình chat mặc định có context 2048, tối đa lịch sử 6 lượt/6000 ký tự, `chat_output_tokens=350`; chat thử tối đa hai lần trước khi dùng phản hồi an toàn. Ngữ pháp có ngân sách AI 4 giây, rules 5 giây, cache 300 giây theo Settings; đây là cấu hình, chưa phải độ trễ đo thực tế.

Phân tích ngữ pháp không chỉ là gửi văn bản thẳng tới LLM: `grammar_pipeline.py` kết hợp kiến thức từ điển, tokenization, mẫu và kiểm tra bản dịch/căn cứ. Sinh bộ luyện dùng `grammar_generation.py` với timeout và giới hạn theo người dùng. Các template JSON và schema trong service ràng buộc đầu ra, nhưng cần kiểm tra cả validator và dữ liệu nguồn.

**Hình 10.1. Luồng phân tích ngữ pháp ở mức module.** Kết quả có thể một phần khi AI không đủ điều kiện hoặc không đạt kiểm tra.

![Hình 10.1. Luồng phân tích ngữ pháp ở mức module](diagrams/hinh-10-1.svg)

[SVG](diagrams/hinh-10-1.svg) · [PNG](diagrams/hinh-10-1.png) · [Mã Mermaid](diagrams/hinh-10-1.mmd)

<details>
<summary>Xem mã Mermaid của Hình 10.1</summary>

```mermaid
%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%
flowchart LR
  Text[Văn bản + ngôn ngữ + stage] --> Validate[Validate request]
  Validate --> Pipeline[grammar_pipeline]
  Pipeline --> Rules[Lexicon / morphology / mẫu và cấp]
  Pipeline --> Cache[Cache có thời hạn]
  Pipeline --> AI[AI bổ trợ có timeout]
  Rules --> Check[Kiểm tra căn cứ / bản dịch / ngôn ngữ]
  AI --> Check
  Check --> Result[Complete hoặc partial + evidence + timing]
  Result --> UI[Giao diện phân tích / báo dịch sai]
```

</details>

### 10.3. Xử lý lỗi và câu trả lời sai

Chat kiểm tra ngôn ngữ, nội dung ngoài phạm vi, nhãn nội bộ, độ dài, dấu hiệu prompt echo và căn cứ; nếu không đạt thì dùng câu trả lời kiểm chứng trước đó hoặc thông báo chưa chắc chắn. Nhánh Ollama phát hiện output bị cắt/chưa hoàn chỉnh; dịch không có nguồn được gắn nhãn gợi ý chưa đối chiếu. Người học có thể góp ý câu chat, báo bản dịch ngữ pháp và báo chấm Kanji sai; các báo cáo lưu trong bảng tương ứng. Các cơ chế này giảm lỗi nhưng không phải bằng chứng loại bỏ hallucination.

Kanji nhận dạng chữ tự do sử dụng CNN và hậu xử lý để trả ứng viên; luyện viết chữ mục tiêu dùng template/nét hình học, có tùy chọn cảnh báo nhận dạng. Không mô tả điểm nét là xác suất CNN hoặc coi model nhận dạng là người chấm duy nhất. `ml/kanji_model.py` định nghĩa ảnh đầu vào mặc định 64×64, bốn khối convolution với số kênh 32/64/128/256, batch normalization, pooling và classifier có dropout. Chưa suy ra độ chính xác thực tế từ kiến trúc này.

Một sai lệch đáng chú ý: tài liệu hướng dẫn dữ liệu yêu cầu không dùng hash embedding để lấp chỗ thiếu; `vector_db.py` hiện vẫn fallback bằng `hash()`. Hash Python cũng không bảo đảm ổn định giữa các tiến trình mặc định. Cần kiểm tra nguồn gốc vector đã lưu, cơ chế tái lập, cache theo 200 ký tự đầu và ảnh hưởng khi trộn vector thật/fallback. Đánh giá chất lượng AI có bộ chuẩn, tập kiểm định tách biệt, ngưỡng chấp nhận, sai số theo cấp và kiểm chứng người dùng thật: **[CẦN BỔ SUNG BS-09]**.

### 10.4. Chi phí và dữ liệu người học

Có giới hạn prompt/output, timeout, cache phân tích, giới hạn sinh bài ngữ pháp mặc định 100 đơn vị theo cách đếm của service trong cửa sổ một giờ và giới hạn dịch từ điển riêng; dịch từ điển AI mặc định tắt. `rate_limit_per_minute=60` mới là khai báo Settings; chưa tìm thấy middleware thực thi giới hạn toàn API. Giới hạn xu minigame mặc định 100/ngày là giới hạn kinh tế trò chơi, không phải ngân sách AI.

Chưa có bằng chứng quota tiền theo tài khoản/tháng, cảnh báo hóa đơn hay circuit breaker chi phí toàn hệ thống. Dùng Ollama cục bộ giảm yêu cầu gửi dữ liệu tới provider bên ngoài nhưng vẫn tiêu thụ CPU/GPU/RAM. Nếu chọn OpenAI, nội dung prompt cần được rà soát trước khi truyền; không có căn cứ để tuyên bố đã ẩn danh tự động mọi văn bản/CV. Chính sách lưu dữ liệu học, CV, audio, mẫu nét; đồng ý sử dụng mẫu huấn luyện; lưu vết và xóa dữ liệu trên backup/provider: xem **BS-04**.

Cần phân biệt hai cơ chế lưu nét: báo chấm sai luyện viết yêu cầu `confirmed`, trong khi `kanji_recognition_service.py` cũng có nhánh lưu mẫu nhận dạng ra `ml/user_samples`, và API correction gọi sample store. Vì vậy không thể tuyên bố mọi mẫu nhận dạng chỉ được lưu sau cùng một bước đồng ý. `KanjiSampleStore` ghi ảnh, strokes và metadata vào file; chính sách xóa tài khoản phải được kiểm tra cả kho này. Module STT xử lý audio trong bộ nhớ, giới hạn 5 MiB/60 giây theo mã, nhưng voice vẫn chưa mount.

## 11. Bảo mật và kiểm thử

### 11.1. Cơ chế bảo mật hiện có

Mật khẩu dùng bcrypt; đăng ký yêu cầu username phù hợp pattern và mật khẩu tối thiểu 6 ký tự. JWT có `exp`, `sub`; phiên mới có `sid` và `jti`. Refresh credential lưu SHA-256 trong AuthSession, xoay bằng compare-and-swap để chống dùng lại đồng thời; logout thu hồi session. `get_current_user` vẫn nhận token không có `sid` nếu JWT hợp lệ và tìm được user; cần xác định có chủ đích hỗ trợ token cũ hay phải bắt buộc phiên.

Web lưu access/refresh trong localStorage; transport xử lý gia hạn và tranh chấp nhiều tab. Mobile native dùng SecureStore với quyền truy cập khi thiết bị mở khóa. Việc lưu token web có rủi ro khi XSS; chưa có căn cứ khẳng định đã triển khai cookie HttpOnly, CSP hoặc MFA. CORS và TrustedHost có cấu hình nhưng không thay thế phân quyền API.

Thư viện dùng policy deny-by-default: người học nhìn thấy tài liệu system và personal của mình; sửa/xóa chỉ tài liệu personal sở hữu. Trích xuất URL chặn địa chỉ không global, giới hạn port 80/443, kiểm tra lại redirect và kết nối IP đã phân giải để giảm SSRF; file/text/page đều có giới hạn. Không suy diễn rằng các endpoint upload khác có cùng cơ chế nếu không dùng cùng service.

**Bảng 11.1. Vấn đề bảo mật và vận hành cần rà soát.** Đây là phát hiện phân tích tĩnh, chưa phải kết quả khai thác hay kiểm thử xâm nhập.

| Điểm | Bằng chứng/ảnh hưởng | Việc kiểm tra |
|---|---|---|
| API ghi công khai | `api/kanji.py` POST Kanji/vocabulary không yêu cầu user | Quyết định quyền import/tạo dữ liệu và bổ sung kiểm thử 401/403 |
| Game legacy dùng trạng thái chung | `game_service.py`: USER_QUIZ/USER_FLASHCARD toàn cục, handler không xác thực | Khả năng người dùng ghi đè bộ của nhau; mất dữ liệu khi restart/đa worker |
| CV parse/upload công khai | `api/internship.py` thiếu dependency user ở hai handler này | Kiểm tra giới hạn file, chống lạm dụng và luồng truyền dữ liệu tới AI |
| Lỗi lộ nội bộ | Global handler trả `str(exc)` trong detail; một số handler cũng đưa exception vào HTTP lỗi | Thay bằng thông báo công khai và mã tra cứu log khi triển khai |
| Rate limit tổng thể chưa có | Settings có trường nhưng chưa thấy nơi sử dụng | Thử tải, brute force, quota giữa worker |
| JWT cũ không sid | Nhánh `if sid` trong `core/auth.py` | Xác nhận chính sách thu hồi và vô hiệu hóa token cũ |
| File vector và scheduler trong tiến trình | Ghi file JSON, cache trong RAM; scheduler khởi động theo app | Kiểm tra mất cập nhật/nhắc trùng ở nhiều worker, backup và phục hồi |
| Bí mật cấu hình mẫu | Có giá trị mặc định/mẫu trong repo | Thay bằng secret riêng khi triển khai; không sao chép giá trị vào tài liệu |

### 11.2. Kế hoạch và bằng chứng kiểm thử

Repo có test Python tại `backend/tests/`, test Node web tại `frontend/tests/`, test TS mobile tại `mobile/tests/`, test logic chung tại `shared-games/tests/` và các script browser/smoke. Tên file test là bằng chứng đã có ca kiểm thử, không đủ để kết luận ca đang pass. Các báo cáo trong docs ghi kết quả lịch sử, chỉ có giá trị trong phạm vi môi trường/lần chạy ghi ở tài liệu đó.

**Bảng 11.2. Test case chính và nguồn đối chiếu.** Kết quả chạy mới chưa được thực hiện; “đề xuất” không được tính vào số test hiện có.

| Mã | Ca kiểm thử và kết quả mong đợi | Bằng chứng hoặc tính chất |
|---|---|---|
| TC-01 | Đăng nhập, refresh đồng thời, logout; refresh cũ không dùng lại được | `frontend/tests/sessionTransport.test.mjs`, `mobile/tests/session-refresh.test.ts`; cần chạy kiểm chứng backend session thực tế |
| TC-02 | Tài liệu personal không lộ qua list/search/detail/RAG; không sửa được system | `backend/tests/test_document_scope_sessions.py`, `test_library_workspace.py`, `frontend/tests/libraryPermissions.test.mjs` |
| TC-03 | URL private/redirect về private/file quá lớn/encoding sai bị từ chối | `backend/tests/test_library_extraction.py` |
| TC-04 | Chat đúng ngôn ngữ, có căn cứ; thiếu căn cứ trả chưa chắc chắn | `backend/tests/test_chat_grounding.py`, `test_chat_language.py`, `test_chat_v3.py`, `test_chat_quality.py` |
| TC-05 | Phân tích ngữ pháp không bịa mẫu; timeout trả partial hoặc lỗi đúng | `backend/tests/test_grammar_pipeline.py`, `test_grammar_grounded.py`, `test_grammar_analysis_language.py` |
| TC-06 | Đánh giá đầu vào đúng revision, hết hạn, thiếu ngân hàng và confirm | `backend/tests/test_placement.py`, `test_placement_v2.py`, `test_placement_bank.py` |
| TC-07 | CNN/template đúng nhãn, giới hạn input; không nhầm độ phủ với accuracy | `backend/tests/test_kanji_recognition_service.py`, `test_kanji_model_deployment.py`, `test_kanji_cnn_flow.py` |
| TC-08 | Preview luyện viết không lưu; final gửi lại không trùng; báo sai cần đồng ý | `backend/tests/test_kanji_writing.py` (gồm ca consent/report), `backend/tests/test_kanji_writing_alignment.py` |
| TC-09 | Flashcard/assessment đúng chủ, chấm ở server, request trùng khác payload bị từ chối | `backend/tests/test_flashcards.py`, `test_flashcard_assessments.py`, `mobile/tests/cloud-flashcards.test.ts` |
| TC-10 | Daily hoàn thành/thưởng lặp không nhân điểm; cap xu có hiệu lực | `backend/tests/test_daily_task.py`, `test_rewards.py`, `test_minigame_rewards.py` |
| TC-11 | Audio có quyền, bài nghe đúng revision/đáp án, video/subtitle sai bị từ chối | `backend/tests/test_listening_exercises.py`, `test_listening_video.py`, `mobile/tests/media-filters-audio.test.ts` |
| TC-12 | Export/reset/delete chỉ ảnh hưởng tài khoản hiện tại, không xuất hash/token | `backend/tests/test_personal_export.py`, `mobile/tests/personal-export.test.ts`; cần kiểm tra dữ liệu file/backup ngoài DB |
| TC-13 | `/voice/scenarios` từ app.main hiện không hoạt động; sau tích hợp phải kiểm tra toàn luồng | Phát hiện đăng ký router; test tích hợp runtime **đề xuất** |
| TC-14 | Endpoint ghi công khai bị kiểm soát theo quyền sẽ được quyết định | Kiểm thử bảo mật **đề xuất**, không khẳng định hiện đã chặn |
| TC-15 | Tải đồng thời PostgreSQL, index nhiều worker, phục hồi backup, thiết bị thật | Kiểm thử phi chức năng **đề xuất**, chưa có chứng nhận hiện tại |

**Bảng 11.3. Ma trận truy vết yêu cầu, biểu đồ và kiểm thử.** Hình/UC và test phải được đọc cùng nhau để đánh giá đủ phạm vi. Validate/render biểu đồ chỉ kiểm chứng tài liệu có thể dựng ảnh, không chứng minh nghiệp vụ hay chất lượng AI đã đạt yêu cầu.

| Nhóm yêu cầu | Use case và góc nhìn thiết kế | Test/chứng cứ kiểm tra tương ứng |
|---|---|---|
| FR-01, FR-02: tài khoản/phiên | UC-01; Hình 3.2, 4.6, 7.2 | TC-01, TC-12; kiểm tra AuthSession và DTO không lộ hash |
| FR-03: đầu vào | UC-02; Hình 3.7, 4.3, 4.10 | TC-06; ngân hàng, revision, hết hạn và confirm |
| FR-04, FR-05: chat | UC-03; Hình 3.3, 4.1, 4.2, 7.2 | TC-04; hội thoại đúng chủ, ngôn ngữ, căn cứ và fallback |
| FR-06–FR-08: ngữ pháp | UC-10; Hình 3.4, 4.7–4.9, 7.3, 10.1 | TC-05; kiểm tra thêm progress do người học chọn và không có dòng not_started |
| FR-09: thư viện | UC-04; Hình 3.5, 5.2, 6.1 | TC-02, TC-03; system/personal và trích xuất file/URL |
| FR-10–FR-13: Kanji | UC-05, UC-11; Hình 3.8, 4.4, 6.1 | TC-07, TC-08; phân biệt nhận dạng CNN và chấm template |
| FR-14: flashcard tài khoản | UC-06; Hình 3.6, 4.11, 7.4 | TC-09; assessment snapshot, chấm và idempotency |
| FR-15: quiz/flashcard legacy | Hình 3.1, 5.2; phần hạn chế API game | TC-14 đề xuất; không coi dữ liệu toàn cục là dữ liệu riêng từng user |
| FR-16, FR-19, FR-20: daily/game/thưởng | UC-07; Hình 3.6, 4.5 | TC-10; khóa/giao dịch, số dư và cap xu |
| FR-17: nghe | UC-08; Hình 3.5, 5.2, 5.3 | TC-11; quyền audio, revision và video/phụ đề |
| FR-18, FR-21, FR-24: tiến độ/nhắc/theme | Hình 3.1, 5.2, 5.3, 9.1 | Kiểm tra module và thiết bị; TC-15 là kiểm chứng cần bổ sung |
| FR-22: phỏng vấn | UC-09; Hình 3.1, 5.1–5.3 | Có web/backend; chưa có màn mobile, cần chạy kiểm thử nghiệp vụ riêng |
| FR-23: voice | Nét đứt Hình 3.1, 5.1, 5.2, 9.1 | TC-13 đề xuất; chưa mount router, không đưa vào luồng đã nghiệm thu |

Khảo sát ứng dụng chỉ kiểm tra tĩnh: cú pháp AST, đăng ký router, số lượng/cấu trúc model và liên kết nguồn. Bổ sung kiểm chứng biên soạn gồm validate nghiêm ngặt, render và kiểm tra tệp sơ đồ qua UML-MCP; kết quả riêng được ghi tại `docs/diagrams/manifest.json` và hướng dẫn trong thư mục này. Không khởi động ứng dụng, không migration/seed, không gọi AI học tiếng Nhật và không chạy test có thể ghi dữ liệu người học. Báo cáo test ứng dụng mới gắn commit, cấu hình, bộ dữ liệu, lệnh chạy và kết quả: **[CẦN BỔ SUNG BS-10]**.

## 12. Kết luận, hạn chế và hướng phát triển

SenpaiAI đã có nền tảng web/mobile với nhiều module học tập, backend dùng chung, lưu bằng chứng học tập và cơ chế AI ưu tiên nguồn. Các thành phần dữ liệu, đánh giá, luyện tập và phần thưởng có triển khai thực tế; tuy nhiên còn khác biệt giữa tài liệu và mã, giữa client và server, và giữa tính năng có code với khả năng vận hành.

Các hạn chế đã xác định gồm router voice chưa mount; API ghi dữ liệu và game legacy chưa được bảo vệ tương ứng các module cá nhân; kho vector JSON khác mô tả ChromaDB; fallback hash có vấn đề về tái lập; chưa có chứng nhận tải, chất lượng AI và triển khai production. Không kết luận toàn bộ hệ thống hoàn thành chỉ dựa trên số màn hình, test hoặc số lớp mô hình.

Hướng phát triển **đề xuất, chưa coi là đã triển khai**: hoàn thiện tích hợp voice; thống nhất API/alias và response schema; xác định quyền ghi học liệu; loại trạng thái legacy toàn cục; chuẩn hóa index/embedding và đồng thời; bổ sung giám sát/quota/ẩn thông tin lỗi; đánh giá AI có tập độc lập; hoàn thiện chính sách dữ liệu và kiểm thử thiết bị, tải, khôi phục. Trước khi triển khai các đề xuất, cần xác nhận ưu tiên và phạm vi dự án.

### 12.1. Danh sách thông tin cần bổ sung

**Bảng 12.1. Sổ theo dõi [CẦN BỔ SUNG].** Các mã được dùng xuyên suốt để tránh lặp yêu cầu mơ hồ.

| Mã | Nội dung cần cung cấp/xác minh |
|---|---|
| BS-01 | Yêu cầu nghiệp vụ đã duyệt, chân dung người học, chỉ tiêu hiệu quả sư phạm và phạm vi nghiệm thu |
| BS-02 | SLA độ trễ, tải đồng thời, dung lượng mục tiêu, cấu hình phần cứng và kết quả đo |
| BS-03 | Chính sách backup, thử restore, RPO/RTO, cảnh báo và giám sát |
| BS-04 | Chính sách riêng tư, thời hạn lưu/xóa, đồng ý dùng dữ liệu/CV/audio/nét, gửi provider ngoài và ngân sách AI |
| BS-05 | Môi trường triển khai thật, domain/TLS, reverse proxy, worker, secret management và phát hành |
| BS-06 | Schema chi tiết/phiên bản cho các cột JSON, enum nghiệp vụ và xác nhận schema DB thực tế |
| BS-07 | OpenAPI từ runtime sạch, hợp đồng response động/lỗi service, endpoint chuẩn và xử lý alias |
| BS-08 | UI chuẩn, đánh giá khả dụng/accessibility và nghiệm thu Android/iOS thật |
| BS-09 | Bộ đánh giá AI độc lập, ngưỡng chính xác, độ phủ học liệu/ngân hàng và trạng thái model/index đang dùng |
| BS-10 | Báo cáo kiểm thử mới theo commit, môi trường, dữ liệu và kết quả thực thi |

### 12.2. Các điểm nên kiểm tra lại trước nghiệm thu

1. Xác nhận bản code triển khai có đúng `backend/app/main.py` hiện tại; kiểm tra voice và các alias `/api/api/kanji/...`.
2. Kiểm tra quyền POST Kanji/từ vựng, upload/parse CV và API game legacy; chưa có vai trò quản trị trong `User`.
3. Đối chiếu Alembic đến 0034, `create_all`, dữ liệu seed thực tế và các chỉ dẫn README cũ đến 0025/nhánh khác; xác nhận model Qwen/Gemma vì Settings và Compose khác nhau.
4. Kiểm tra vector JSON, nguồn embedding/fallback, tái lập sau restart và an toàn nhiều worker; không báo cáo đang dùng Chroma collection nếu chưa đổi code.
5. Xác minh độ phủ placement, ngữ pháp, từ vựng, Kanji và audio qua script status; không coi dữ liệu đóng gói là dữ liệu đã import.
6. Thử lỗi dịch vụ AI, câu trả lời sai, gửi lại request, quyền chủ sở hữu, refresh phiên và xóa/xuất dữ liệu.
7. Thử thiết bị thật cho micro/âm thanh/nhắc học; xác nhận khác biệt web/mobile, đặc biệt phỏng vấn và video.
8. Rà soát secret mặc định, thông tin lỗi, localStorage, quota, backup và policy dữ liệu trước khi public.

## Phụ lục A. Từ điển dữ liệu quan hệ

Phần dưới được trích từ AST của ORM, không import ứng dụng và không kết nối DB. PK = khóa chính, FK = khóa ngoại; nullable không khai báo theo mặc định SQLAlchemy là cho phép null, trừ PK. Default/server_default biểu diễn giá trị/hàm khai báo, không phải dữ liệu đang có. Ràng buộc bảng và index được ghi riêng sau từng bảng. Không có giá trị tài khoản, mẫu nét hay bí mật thực tế trong phần này.

### A.1. flashcard_decks

**Bảng A.1. Cấu trúc bảng `flashcard_decks`.** Lớp `FlashcardDeck`. Nguồn: [backend/app/models/database.py:25](../backend/app/models/database.py#L25). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `title` | `String(160)` | `nullable=False` | Tiêu đề |
| `description` | `String(2000)` | `nullable=False; default=''` | Mô tả |
| `jlpt_level` | `String(2)` | `nullable=True` | Cấp JLPT |
| `topic` | `String(100)` | `nullable=False; default=''` | Chủ đề |
| `is_private` | `Boolean` | `nullable=False; default=True; server_default='true'` | Cờ riêng tư |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |
| `updated_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm cập nhật |

Ràng buộc cấp bảng/index: `(Index('ix_flashcard_decks_owner_time', 'user_id', 'updated_at'), {'sqlite_autoincrement': True})`.

### A.2. flashcard_cards

**Bảng A.2. Cấu trúc bảng `flashcard_cards`.** Lớp `FlashcardCard`. Nguồn: [backend/app/models/database.py:39](../backend/app/models/database.py#L39). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `deck_id` | `Integer` | `nullable=False; ForeignKey('flashcard_decks.id', ondelete='CASCADE'); index=True` | Bộ thẻ liên quan |
| `position` | `Integer` | `nullable=False` | Thứ tự trong tập |
| `front` | `String(1000)` | `nullable=False` | Nội dung mặt trước |
| `back` | `String(2000)` | `nullable=False` | Nội dung mặt sau |
| `reading` | `String(500)` | `nullable=False; default=''` | Cách đọc |
| `note` | `String(2000)` | `nullable=False; default=''` | Ghi chú |
| `fingerprint` | `String(64)` | `nullable=False` | Dấu vân tay nội dung chống trùng |

Ràng buộc cấp bảng/index: `(UniqueConstraint('deck_id', 'fingerprint', name='uq_flashcard_content'), {'sqlite_autoincrement': True})`.

### A.3. flashcard_progress

**Bảng A.3. Cấu trúc bảng `flashcard_progress`.** Lớp `FlashcardProgress`. Nguồn: [backend/app/models/database.py:52](../backend/app/models/database.py#L52). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `user_id` | `Integer` | `nullable=False (PK); PK; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `card_id` | `Integer` | `nullable=False (PK); PK; ForeignKey('flashcard_cards.id', ondelete='CASCADE')` | Thẻ liên quan |
| `state` | `String(12)` | `nullable=False; default='new'` | Trạng thái học |
| `stage` | `Integer` | `nullable=False; default=0` | Giai đoạn ôn |
| `due_at` | `DateTime(timezone=True)` | `nullable=True` | Thời điểm đến hạn ôn |
| `correct` | `Integer` | `nullable=False; default=0` | Số đúng |
| `wrong` | `Integer` | `nullable=False; default=0` | Số sai |
| `last_reviewed_at` | `DateTime(timezone=True)` | `nullable=True` | Lần ôn gần nhất |
| `starred` | `Boolean` | `nullable=False; default=False` | Cờ yêu thích |

Ràng buộc cấp bảng/index: `(Index('ix_flashcard_progress_owner_due', 'user_id', 'due_at'),)`.

### A.4. flashcard_sessions

**Bảng A.4. Cấu trúc bảng `flashcard_sessions`.** Lớp `FlashcardSession`. Nguồn: [backend/app/models/database.py:66](../backend/app/models/database.py#L66). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `request_key` | `String(64)` | `nullable=False` | Khóa yêu cầu gửi lại |
| `payload_hash` | `String(64)` | `nullable=False` | Hash payload chống gửi lại khác nội dung |
| `mode` | `String(20)` | `nullable=False` | Chế độ xử lý/học |
| `card_count` | `Integer` | `nullable=False` | Số thẻ |
| `correct` | `Integer` | `nullable=False` | Số đúng |
| `wrong` | `Integer` | `nullable=False` | Số sai |
| `duration_seconds` | `Integer` | `nullable=False` | Thời lượng giây |
| `results` | `JSON` | `nullable=False` | Danh sách kết quả JSON |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |

Ràng buộc cấp bảng/index: `(UniqueConstraint('user_id', 'request_key', name='uq_flashcard_session_request'), Index('ix_flashcard_sessions_owner_time', 'user_id', 'created_at'))`.

### A.5. flashcard_transfers

**Bảng A.5. Cấu trúc bảng `flashcard_transfers`.** Lớp `FlashcardTransfer`. Nguồn: [backend/app/models/database.py:83](../backend/app/models/database.py#L83). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `source_key` | `String(64)` | `nullable=False` | Khóa nguồn |
| `deck_id` | `Integer` | `nullable=True; ForeignKey('flashcard_decks.id', ondelete='SET NULL')` | Bộ thẻ liên quan |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |

Ràng buộc cấp bảng/index: `(UniqueConstraint('user_id', 'source_key', name='uq_flashcard_transfer'),)`.

### A.6. flashcard_assessments

**Bảng A.6. Cấu trúc bảng `flashcard_assessments`.** Lớp `FlashcardAssessment`. Nguồn: [backend/app/models/database.py:93](../backend/app/models/database.py#L93). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `String(36)` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `deck_id` | `Integer` | `nullable=False; ForeignKey('flashcard_decks.id', ondelete='CASCADE')` | Bộ thẻ liên quan |
| `request_key` | `String(64)` | `nullable=False` | Khóa yêu cầu gửi lại |
| `payload_hash` | `String(64)` | `nullable=False` | Hash payload chống gửi lại khác nội dung |
| `mode` | `String(12)` | `nullable=False` | Chế độ xử lý/học |
| `status` | `String(12)` | `nullable=False; default='active'` | Trạng thái nghiệp vụ |
| `questions` | `JSON` | `nullable=False` | Câu hỏi hoặc snapshot JSON |
| `result` | `JSON` | `nullable=True` | Kết quả JSON |
| `submission_hash` | `String(64)` | `nullable=True` | Hash dữ liệu nộp |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |

Ràng buộc cấp bảng/index: `(UniqueConstraint('user_id', 'request_key', name='uq_flashcard_assessment_request'), Index('ix_flashcard_assessment_owner_time', 'user_id', 'created_at'))`.

### A.7. users

**Bảng A.7. Cấu trúc bảng `users`.** Lớp `User`. Nguồn: [backend/app/models/database.py:110](../backend/app/models/database.py#L110). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK; index=True` | Định danh bản ghi |
| `email` | `String` | `nullable=False; unique=True; index=True` | Email đăng nhập |
| `username` | `String` | `nullable=False; unique=True; index=True` | Tên tài khoản |
| `hashed_password` | `String` | `nullable=False` | Hash mật khẩu, không lưu mật khẩu thuần |
| `is_active` | `Boolean` | `nullable=True (mặc định); default=True` | Trạng thái hoạt động |
| `created_at` | `DateTime(timezone=True)` | `nullable=True (mặc định); server_default=func.now()` | Thời điểm tạo |
| `updated_at` | `DateTime(timezone=True)` | `nullable=True (mặc định); onupdate=func.now()` | Thời điểm cập nhật |
| `current_jlpt_level` | `String` | `nullable=True (mặc định); default='N5'` | Cấp JLPT hiện tại |
| `placement_override` | `JSON` | `nullable=True` | Thông tin chọn cấp thủ công |
| `learning_goals` | `JSON` | `nullable=True (mặc định); default=list` | Mục tiêu học |
| `exercise_points` | `Integer` | `nullable=False; default=0; server_default='0'` | Điểm luyện tập |
| `ui_language` | `String(2)` | `nullable=True` | Ngôn ngữ giao diện |

### A.8. weekly_learning_goals

**Bảng A.8. Cấu trúc bảng `weekly_learning_goals`.** Lớp `WeeklyLearningGoal`. Nguồn: [backend/app/models/database.py:135](../backend/app/models/database.py#L135). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `user_id` | `Integer` | `nullable=False (PK); PK; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `study_days` | `Integer` | `nullable=False; default=4; server_default='4'` | Số ngày học mục tiêu/tuần |
| `lessons` | `Integer` | `nullable=False; default=10; server_default='10'` | Số bài mục tiêu/tuần |
| `updated_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now(); onupdate=func.now()` | Thời điểm cập nhật |

Ràng buộc cấp bảng/index: `(CheckConstraint('study_days BETWEEN 1 AND 7', name='ck_weekly_learning_goal_days'), CheckConstraint('lessons BETWEEN 1 AND 100', name='ck_weekly_learning_goal_lessons'))`.

### A.9. exercise_history

**Bảng A.9. Cấu trúc bảng `exercise_history`.** Lớp `ExerciseHistory`. Nguồn: [backend/app/models/database.py:147](../backend/app/models/database.py#L147). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `source_type` | `String(32)` | `nullable=False` | Loại nguồn |
| `source_id` | `String(160)` | `nullable=False` | ID nguồn, có thể là liên kết logic |
| `fingerprint` | `String(64)` | `nullable=False` | Dấu vân tay nội dung chống trùng |
| `normalized_content` | `Text` | `nullable=False` | Nội dung chuẩn hóa |
| `jlpt_level` | `String(2)` | `nullable=False` | Cấp JLPT |
| `skill` | `String(24)` | `nullable=False` | Kỹ năng |
| `served_count` | `Integer` | `nullable=False; default=0; server_default='0'` | Số lần cấp bài |
| `last_served_at` | `DateTime(timezone=True)` | `nullable=False` | Lần cấp bài gần nhất |
| `last_result` | `Boolean` | `nullable=True` | Kết quả gần nhất |
| `last_answered_at` | `DateTime(timezone=True)` | `nullable=True` | Lần trả lời gần nhất |
| `correct_streak` | `Integer` | `nullable=False; default=0; server_default='0'` | Chuỗi trả lời đúng |
| `due_at` | `DateTime(timezone=True)` | `nullable=True` | Thời điểm đến hạn ôn |
| `last_context` | `String(32)` | `nullable=False` | Ngữ cảnh cấp bài gần nhất |

Ràng buộc cấp bảng/index: `(UniqueConstraint('user_id', 'source_type', 'source_id', name='uq_exercise_history_source'), Index('ix_exercise_history_user_fingerprint', 'user_id', 'fingerprint'), Index('ix_exercise_history_user_last_served', 'user_id', 'last_served_at'))`.

### A.10. exercise_deliveries

**Bảng A.10. Cấu trúc bảng `exercise_deliveries`.** Lớp `ExerciseDelivery`. Nguồn: [backend/app/models/database.py:171](../backend/app/models/database.py#L171). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `history_id` | `Integer` | `nullable=False; ForeignKey('exercise_history.id', ondelete='CASCADE')` | Lịch sử liên quan |
| `source_type` | `String(32)` | `nullable=False` | Loại nguồn |
| `source_id` | `String(160)` | `nullable=False` | ID nguồn, có thể là liên kết logic |
| `context` | `String(32)` | `nullable=False` | Ngữ cảnh nghiệp vụ |
| `context_ref` | `String(160)` | `nullable=False` | Tham chiếu ngữ cảnh |
| `served_at` | `DateTime(timezone=True)` | `nullable=False` | Thời điểm cấp bài |
| `answered_at` | `DateTime(timezone=True)` | `nullable=True` | Thời điểm trả lời |
| `result` | `Boolean` | `nullable=True` | Kết quả JSON |

Ràng buộc cấp bảng/index: `(UniqueConstraint('user_id', 'context', 'context_ref', 'source_type', 'source_id', name='uq_exercise_delivery_ref'), Index('ix_exercise_deliveries_user_context', 'user_id', 'context', 'context_ref'), Index('ix_exercise_deliveries_history', 'history_id'))`.

### A.11. placement_attempts

**Bảng A.11. Cấu trúc bảng `placement_attempts`.** Lớp `PlacementAttempt`. Nguồn: [backend/app/models/database.py:190](../backend/app/models/database.py#L190). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `status` | `String(20)` | `nullable=False; default='in_progress'` | Trạng thái nghiệp vụ |
| `language` | `String(2)` | `nullable=False` | Ngôn ngữ |
| `bank` | `JSON` | `nullable=False` | Snapshot ngân hàng JSON |
| `questions` | `JSON` | `nullable=False; default=list` | Câu hỏi hoặc snapshot JSON |
| `answers` | `JSON` | `nullable=False; default=list` | Đáp án đã gửi |
| `available_levels` | `JSON` | `nullable=False` | Các cấp khả dụng |
| `target_level` | `String(2)` | `nullable=False; default='N5'` | Cấp mục tiêu |
| `skill_scores` | `JSON` | `nullable=True` | Điểm theo kỹ năng |
| `recommended_level` | `String(2)` | `nullable=True` | Cấp khuyến nghị |
| `result` | `JSON` | `nullable=True` | Kết quả JSON |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |
| `completed_at` | `DateTime(timezone=True)` | `nullable=True` | Thời điểm hoàn thành |
| `confirmed_at` | `DateTime(timezone=True)` | `nullable=True` | Thời điểm xác nhận |
| `assessment_mode` | `String(24)` | `nullable=False; default='legacy'; server_default='legacy'` | Chế độ đánh giá |
| `selected_level` | `String(2)` | `nullable=True` | Cấp đã chọn |
| `estimated_level` | `String(2)` | `nullable=True` | Cấp ước lượng |
| `expires_at` | `DateTime(timezone=True)` | `nullable=True` | Thời hạn tuyệt đối |
| `total_score` | `Float` | `nullable=True` | Tổng điểm |
| `scoring_version` | `String(30)` | `nullable=False; default='legacy-v1'; server_default='legacy-v1'` | Phiên bản cách chấm |
| `estimation_version` | `String(30)` | `nullable=False; default='legacy-v1'; server_default='legacy-v1'` | Phiên bản ước lượng |
| `revision` | `Integer` | `nullable=False; default=0; server_default='0'` | Phiên bản kiểm soát cập nhật |

Ràng buộc cấp bảng/index: `(Index('ix_placement_attempts_user_created', 'user_id', 'created_at'),)`.

### A.12. placement_stimuli

**Bảng A.12. Cấu trúc bảng `placement_stimuli`.** Lớp `PlacementStimulus`. Nguồn: [backend/app/models/database.py:219](../backend/app/models/database.py#L219). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `source_key` | `String(160)` | `nullable=False` | Khóa nguồn |
| `version` | `Integer` | `nullable=False; default=1` | Phiên bản nội dung |
| `kind` | `String(12)` | `nullable=False` | Loại dữ liệu |
| `content` | `JSON` | `nullable=False` | Nội dung |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |

Ràng buộc cấp bảng/index: `(UniqueConstraint('source_key', 'version', name='uq_placement_stimulus_version'),)`.

### A.13. placement_questions

**Bảng A.13. Cấu trúc bảng `placement_questions`.** Lớp `PlacementQuestionBank`. Nguồn: [backend/app/models/database.py:230](../backend/app/models/database.py#L230). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `source_key` | `String(160)` | `nullable=False` | Khóa nguồn |
| `version` | `Integer` | `nullable=False; default=1` | Phiên bản nội dung |
| `level` | `String(2)` | `nullable=False` | Cấp độ theo module |
| `skill` | `String(12)` | `nullable=False` | Kỹ năng |
| `question_type` | `String(20)` | `nullable=False; default='mcq'` | Loại câu hỏi |
| `payload` | `JSON` | `nullable=False` | Nội dung có cấu trúc JSON |
| `answer_key` | `JSON` | `nullable=False` | Đáp án chuẩn phía server |
| `explanation` | `JSON` | `nullable=False` | Lời giải |
| `difficulty` | `Integer` | `nullable=False` | Độ khó |
| `source` | `JSON` | `nullable=False` | Nguồn dữ liệu |
| `publication_status` | `String(16)` | `nullable=False; default='draft'` | Trạng thái công bố |
| `is_demo` | `Boolean` | `nullable=False; default=True` | Cờ minh họa |
| `stimulus_id` | `Integer` | `nullable=True; ForeignKey('placement_stimuli.id')` | Học liệu dẫn nhập liên quan |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |
| `updated_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm cập nhật |

Ràng buộc cấp bảng/index: `(UniqueConstraint('source_key', 'version', name='uq_placement_question_version'), Index('ix_placement_question_published', 'publication_status', 'level', 'skill'))`.

### A.14. placement_attempt_items

**Bảng A.14. Cấu trúc bảng `placement_attempt_items`.** Lớp `PlacementAttemptItem`. Nguồn: [backend/app/models/database.py:254](../backend/app/models/database.py#L254). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `attempt_id` | `Integer` | `nullable=False; ForeignKey('placement_attempts.id', ondelete='CASCADE'); index=True` | Lượt làm bài liên quan |
| `question_id` | `Integer` | `nullable=True; ForeignKey('placement_questions.id')` | Câu hỏi liên quan |
| `source_key` | `String(160)` | `nullable=False` | Khóa nguồn |
| `position` | `Integer` | `nullable=False` | Thứ tự trong tập |
| `snapshot` | `JSON` | `nullable=False` | Snapshot câu hỏi |
| `user_answer` | `JSON` | `nullable=True` | Đáp án người học |
| `is_correct` | `Boolean` | `nullable=True` | Đúng/sai |
| `revision` | `Integer` | `nullable=False; default=0; server_default='0'` | Phiên bản kiểm soát cập nhật |
| `answered_at` | `DateTime(timezone=True)` | `nullable=True` | Thời điểm trả lời |

Ràng buộc cấp bảng/index: `(UniqueConstraint('attempt_id', 'source_key', name='uq_placement_attempt_source'), UniqueConstraint('attempt_id', 'position', name='uq_placement_attempt_position'))`.

### A.15. user_game_profiles

**Bảng A.15. Cấu trúc bảng `user_game_profiles`.** Lớp `UserGameProfile`. Nguồn: [backend/app/models/database.py:272](../backend/app/models/database.py#L272). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `user_id` | `Integer` | `nullable=False (PK); PK; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `points_balance` | `Integer` | `nullable=False; default=0; server_default='0'` | Số dư điểm/xu |
| `current_streak` | `Integer` | `nullable=False; default=0; server_default='0'` | Chuỗi ngày hiện tại |
| `longest_streak` | `Integer` | `nullable=False; default=0; server_default='0'` | Chuỗi ngày dài nhất |
| `last_completed_date` | `Date` | `nullable=True` | Ngày hoàn thành gần nhất |
| `active_theme_id` | `String` | `nullable=False; default='classic'; server_default='classic'` | Giao diện đang dùng |
| `active_background_id` | `String` | `nullable=True` | Nền đang dùng |
| `updated_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now(); onupdate=func.now()` | Thời điểm cập nhật |

Ràng buộc cấp bảng/index: `(CheckConstraint('points_balance >= 0', name='ck_user_game_profiles_balance_nonnegative'),)`.

### A.16. point_transactions

**Bảng A.16. Cấu trúc bảng `point_transactions`.** Lớp `PointTransaction`. Nguồn: [backend/app/models/database.py:286](../backend/app/models/database.py#L286). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `amount` | `Integer` | `nullable=False` | Biến động số dư có dấu |
| `reason` | `String` | `nullable=False` | Lý do giao dịch |
| `ref_type` | `String` | `nullable=True` | Loại đối tượng tham chiếu |
| `ref_id` | `String` | `nullable=True` | ID đối tượng tham chiếu |
| `idempotency_key` | `String` | `nullable=False` | Khóa chống giao dịch lặp |
| `balance_after` | `Integer` | `nullable=False` | Số dư sau giao dịch |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |

Ràng buộc cấp bảng/index: `(CheckConstraint('amount <> 0', name='ck_point_transactions_amount_nonzero'), UniqueConstraint('idempotency_key', name='uq_point_transactions_idempotency_key'), Index('ix_point_transactions_user_created', 'user_id', 'created_at'))`.

### A.17. user_unlocked_items

**Bảng A.17. Cấu trúc bảng `user_unlocked_items`.** Lớp `UserUnlockedItem`. Nguồn: [backend/app/models/database.py:305](../backend/app/models/database.py#L305). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `item_type` | `String` | `nullable=False` | Loại mục/vật phẩm |
| `item_id` | `String` | `nullable=False` | ID mục/vật phẩm |
| `price_paid` | `Integer` | `nullable=False` | Giá bằng điểm/xu |
| `unlocked_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm mở khóa |

Ràng buộc cấp bảng/index: `(CheckConstraint("item_type IN ('theme', 'background')", name='ck_user_unlocked_items_type'), UniqueConstraint('user_id', 'item_type', 'item_id', name='uq_user_unlocked_item'))`.

### A.18. daily_tasks

**Bảng A.18. Cấu trúc bảng `daily_tasks`.** Lớp `DailyTask`. Nguồn: [backend/app/models/database.py:320](../backend/app/models/database.py#L320). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE'); index=True` | Chủ tài khoản |
| `task_date` | `Date` | `nullable=False` | Ngày bài hằng ngày |
| `status` | `String(20)` | `nullable=False; default='in_progress'; server_default='in_progress'` | Trạng thái nghiệp vụ |
| `total_items` | `Integer` | `nullable=False` | Số mục |
| `correct_count` | `Integer` | `nullable=False; default=0; server_default='0'` | Số mục đúng |
| `points_awarded` | `Integer` | `nullable=False; default=0; server_default='0'` | Điểm thưởng |
| `streak_after` | `Integer` | `nullable=False; default=0; server_default='0'` | Chuỗi ngày sau hoàn thành |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |
| `completed_at` | `DateTime(timezone=True)` | `nullable=True` | Thời điểm hoàn thành |

Ràng buộc cấp bảng/index: `(CheckConstraint("status IN ('in_progress', 'completed')", name='ck_daily_tasks_status'), UniqueConstraint('user_id', 'task_date', name='uq_daily_tasks_user_date'))`.

### A.19. daily_task_items

**Bảng A.19. Cấu trúc bảng `daily_task_items`.** Lớp `DailyTaskItem`. Nguồn: [backend/app/models/database.py:339](../backend/app/models/database.py#L339). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `daily_task_id` | `Integer` | `nullable=False; ForeignKey('daily_tasks.id', ondelete='CASCADE'); index=True` | Bài hằng ngày liên quan |
| `position` | `Integer` | `nullable=False` | Thứ tự trong tập |
| `item_type` | `String(20)` | `nullable=False` | Loại mục/vật phẩm |
| `source_id` | `String` | `nullable=False` | ID nguồn, có thể là liên kết logic |
| `question_type` | `String(30)` | `nullable=False` | Loại câu hỏi |
| `payload` | `JSON` | `nullable=False` | Nội dung có cấu trúc JSON |
| `answer_key` | `JSON` | `nullable=False` | Đáp án chuẩn phía server |
| `user_answer` | `JSON` | `nullable=True` | Đáp án người học |
| `is_correct` | `Boolean` | `nullable=True` | Đúng/sai |
| `time_spent_ms` | `Integer` | `nullable=False; default=0; server_default='0'` | Thời gian làm mili giây |
| `answered_at` | `DateTime(timezone=True)` | `nullable=True` | Thời điểm trả lời |

Ràng buộc cấp bảng/index: `(CheckConstraint("item_type IN ('grammar', 'kanji', 'vocab', 'flashcard', 'listening')", name='ck_daily_task_items_type'), UniqueConstraint('daily_task_id', 'position', name='uq_daily_task_item_position'))`.

### A.20. study_item_stats

**Bảng A.20. Cấu trúc bảng `study_item_stats`.** Lớp `StudyItemStat`. Nguồn: [backend/app/models/database.py:360](../backend/app/models/database.py#L360). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE'); index=True` | Chủ tài khoản |
| `item_type` | `String(10)` | `nullable=False` | Loại mục/vật phẩm |
| `item_id` | `String` | `nullable=False` | ID mục/vật phẩm |
| `attempts` | `Integer` | `nullable=False; default=0; server_default='0'` | Số lần thử |
| `wrong_count` | `Integer` | `nullable=False; default=0; server_default='0'` | Số lần sai |
| `last_wrong_at` | `DateTime(timezone=True)` | `nullable=True` | Thời điểm trả lời sai gần nhất |
| `last_seen_at` | `DateTime(timezone=True)` | `nullable=True` | Thời điểm gặp mục học gần nhất |

Ràng buộc cấp bảng/index: `(CheckConstraint("item_type IN ('kanji', 'vocab')", name='ck_study_item_stats_type'), UniqueConstraint('user_id', 'item_type', 'item_id', name='uq_study_item_stat'))`.

### A.21. reminder_settings

**Bảng A.21. Cấu trúc bảng `reminder_settings`.** Lớp `ReminderSettings`. Nguồn: [backend/app/models/database.py:377](../backend/app/models/database.py#L377). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `user_id` | `Integer` | `nullable=False (PK); PK; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `enabled` | `Boolean` | `nullable=False; default=True; server_default='true'` | Bật/tắt |
| `timezone` | `String(100)` | `nullable=False; default='Asia/Ho_Chi_Minh'; server_default='Asia/Ho_Chi_Minh'` | Múi giờ |
| `reminder_time` | `String(5)` | `nullable=False; default='20:00'; server_default='20:00'` | Giờ nhắc học trong múi giờ đã cài |
| `days_of_week` | `JSON` | `nullable=False; default=lambda: list(range(7))` | Các ngày trong tuần |
| `types` | `JSON` | `nullable=False; default=lambda: ['daily_task', 'streak_risk', 'review_due']` | Nhóm thông báo |
| `quiet_start` | `String(5)` | `nullable=False; default='22:00'; server_default='22:00'` | Bắt đầu giờ yên lặng |
| `quiet_end` | `String(5)` | `nullable=False; default='07:00'; server_default='07:00'` | Kết thúc giờ yên lặng |
| `push_enabled` | `Boolean` | `nullable=False; default=False; server_default='false'` | Bật Web Push |
| `max_per_day` | `Integer` | `nullable=False; default=3; server_default='3'` | Tối đa thông báo/ngày |
| `snooze_until` | `DateTime(timezone=True)` | `nullable=True` | Tạm hoãn đến |
| `updated_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now(); onupdate=func.now()` | Thời điểm cập nhật |

### A.22. notifications

**Bảng A.22. Cấu trúc bảng `notifications`.** Lớp `Notification`. Nguồn: [backend/app/models/database.py:394](../backend/app/models/database.py#L394). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `type` | `String(40)` | `nullable=False` | Loại thông báo |
| `title` | `String(200)` | `nullable=False` | Tiêu đề |
| `body` | `Text` | `nullable=False` | Nội dung thông báo |
| `url` | `String(500)` | `nullable=False; default='/daily'; server_default='/daily'` | Đường dẫn điều hướng |
| `data` | `JSON` | `nullable=False; default=dict` | Metadata JSON |
| `dedupe_key` | `String(255)` | `nullable=False` | Khóa chống thông báo trùng |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |
| `read_at` | `DateTime(timezone=True)` | `nullable=True` | Thời điểm đọc |
| `push_sent_at` | `DateTime(timezone=True)` | `nullable=True` | Thời điểm gửi push |

Ràng buộc cấp bảng/index: `(UniqueConstraint('dedupe_key', name='uq_notifications_dedupe_key'), Index('ix_notifications_user_created', 'user_id', 'created_at'))`.

### A.23. push_subscriptions

**Bảng A.23. Cấu trúc bảng `push_subscriptions`.** Lớp `PushSubscription`. Nguồn: [backend/app/models/database.py:414](../backend/app/models/database.py#L414). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE'); index=True` | Chủ tài khoản |
| `endpoint` | `Text` | `nullable=False` | Địa chỉ Web Push subscription |
| `p256dh` | `Text` | `nullable=False` | Khóa mã hóa subscription; không trích giá trị |
| `auth` | `Text` | `nullable=False` | Thông tin xác thực subscription; không trích giá trị |
| `user_agent` | `String(500)` | `nullable=True` | Thông tin tác nhân truy cập |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |
| `last_success_at` | `DateTime(timezone=True)` | `nullable=True` | Lần gửi thành công cuối |
| `failed_count` | `Integer` | `nullable=False; default=0; server_default='0'` | Số lần thất bại |

Ràng buộc cấp bảng/index: `(UniqueConstraint('endpoint', name='uq_push_subscriptions_endpoint'),)`.

### A.24. chat_folders

**Bảng A.24. Cấu trúc bảng `chat_folders`.** Lớp `ChatFolder`. Nguồn: [backend/app/models/database.py:429](../backend/app/models/database.py#L429). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Uuid(as_uuid=True)` | `nullable=False (PK); PK; default=uuid.uuid4` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE'); index=True` | Chủ tài khoản |
| `name` | `Text` | `nullable=False` | Tên hiển thị |
| `sort_order` | `Integer` | `nullable=False; default=0; server_default='0'` | Thứ tự |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |

### A.25. chat_conversations

**Bảng A.25. Cấu trúc bảng `chat_conversations`.** Lớp `ChatConversation`. Nguồn: [backend/app/models/database.py:441](../backend/app/models/database.py#L441). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Uuid(as_uuid=True)` | `nullable=False (PK); PK; default=uuid.uuid4` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE'); index=True` | Chủ tài khoản |
| `folder_id` | `Uuid(as_uuid=True)` | `nullable=True; ForeignKey('chat_folders.id', ondelete='SET NULL'); index=True` | Thư mục hội thoại |
| `title` | `Text` | `nullable=False` | Tiêu đề |
| `title_is_auto` | `Boolean` | `nullable=False; default=True; server_default='true'` | Tiêu đề tự động |
| `is_pinned` | `Boolean` | `nullable=False; default=False; server_default='false'` | Cờ ghim |
| `mode` | `String(10)` | `nullable=False; default='text'; server_default='text'` | Chế độ xử lý/học |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |
| `last_activity_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Hoạt động gần nhất |

Ràng buộc cấp bảng/index: `(Index('ix_chat_conversations_user_activity', 'user_id', 'last_activity_at'), Index('ix_chat_conversations_user_folder', 'user_id', 'folder_id'), Index('ix_chat_conversations_user_pinned', 'user_id', 'is_pinned'))`.

### A.26. chat_history

**Bảng A.26. Cấu trúc bảng `chat_history`.** Lớp `ChatHistory`. Nguồn: [backend/app/models/database.py:462](../backend/app/models/database.py#L462). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id')` | Chủ tài khoản |
| `question` | `Text` | `nullable=False` | Câu hỏi |
| `answer` | `Text` | `nullable=False` | Câu trả lời |
| `jlpt_level` | `String` | `nullable=True (mặc định)` | Cấp JLPT |
| `grammar_points` | `JSON` | `nullable=True (mặc định)` | Điểm ngữ pháp JSON |
| `translation` | `Text` | `nullable=True (mặc định)` | Bản dịch |
| `sources` | `JSON` | `nullable=True (mặc định)` | Nguồn tham khảo JSON |
| `input_mode` | `String(20)` | `nullable=True; default='text'; server_default='text'` | Chế độ nhập |
| `conversation_id` | `Uuid(as_uuid=True)` | `nullable=True; index=True` | ID hội thoại; xem cột FK để phân biệt liên kết logic |
| `scenario` | `String(80)` | `nullable=True` | Tình huống |
| `feedback` | `JSON` | `nullable=True` | Phản hồi JSON |
| `created_at` | `DateTime(timezone=True)` | `nullable=True (mặc định); server_default=func.now()` | Thời điểm tạo |

Ràng buộc cấp bảng/index: `(Index('ix_chat_history_conversation_time', 'conversation_id', 'created_at', 'id'),)`.

### A.27. minigame_reward_rounds

**Bảng A.27. Cấu trúc bảng `minigame_reward_rounds`.** Lớp `MinigameRewardRound`. Nguồn: [backend/app/models/database.py:484](../backend/app/models/database.py#L484). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `String(36)` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `client_id` | `String(180)` | `nullable=False` | ID vòng phía client |
| `game` | `String(20)` | `nullable=False` | Trò chơi |
| `level` | `String(2)` | `nullable=False` | Cấp độ theo module |
| `started_at` | `DateTime(timezone=True)` | `nullable=False` | Thời điểm bắt đầu |
| `finished_at` | `DateTime(timezone=True)` | `nullable=True` | Thời điểm kết thúc |
| `coins` | `Integer` | `nullable=False; default=0; server_default='0'` | Xu của vòng |
| `result` | `JSON` | `nullable=True` | Kết quả JSON |

Ràng buộc cấp bảng/index: `(UniqueConstraint('user_id', 'client_id', name='uq_minigame_reward_client'), CheckConstraint('coins >= 0', name='ck_minigame_reward_coins'), Index('ix_minigame_reward_user_time', 'user_id', 'finished_at'))`.

### A.28. minigame_learning_events

**Bảng A.28. Cấu trúc bảng `minigame_learning_events`.** Lớp `MinigameLearningEvent`. Nguồn: [backend/app/models/database.py:500](../backend/app/models/database.py#L500). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `event_key` | `String(180)` | `nullable=False` | Khóa sự kiện học |
| `game` | `String(20)` | `nullable=False` | Trò chơi |
| `source_type` | `String(12)` | `nullable=False` | Loại nguồn |
| `source_id` | `String(80)` | `nullable=False` | ID nguồn, có thể là liên kết logic |
| `action` | `String(12)` | `nullable=False` | Hành động học |
| `answer` | `String(120)` | `nullable=False; default=''` | Câu trả lời |
| `jlpt_level` | `String(2)` | `nullable=True` | Cấp JLPT |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |

Ràng buộc cấp bảng/index: `(UniqueConstraint('user_id', 'event_key', name='uq_minigame_learning_event'), Index('ix_minigame_learning_user_time', 'user_id', 'created_at'), Index('ix_minigame_learning_source', 'user_id', 'source_type', 'source_id'))`.

### A.29. user_kanji_study_progress

**Bảng A.29. Cấu trúc bảng `user_kanji_study_progress`.** Lớp `UserKanjiStudyProgress`. Nguồn: [backend/app/models/database.py:517](../backend/app/models/database.py#L517). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `user_id` | `Integer` | `nullable=False (PK); PK; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `character` | `String(1)` | `nullable=False (PK); PK` | Ký tự Kanji |
| `level` | `String(2)` | `nullable=False` | Cấp độ theo module |
| `method` | `String(12)` | `nullable=False` | Phương thức học |
| `reviewed_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm học/ôn |

### A.30. user_kanji_notes

**Bảng A.30. Cấu trúc bảng `user_kanji_notes`.** Lớp `UserKanjiNote`. Nguồn: [backend/app/models/database.py:526](../backend/app/models/database.py#L526). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `kanji` | `String(1)` | `nullable=False` | Chữ Kanji mục tiêu |
| `sino_vietnamese` | `String(80)` | `nullable=False; default=''` | Âm Hán Việt |
| `meaning_vi` | `String(2000)` | `nullable=False; default=''` | Nghĩa tiếng Việt |
| `mnemonic` | `String(2000)` | `nullable=False; default=''` | Gợi nhớ |
| `updated_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now(); onupdate=func.now()` | Thời điểm cập nhật |

Ràng buộc cấp bảng/index: `(UniqueConstraint('user_id', 'kanji', name='uq_user_kanji_note'),)`.

### A.31. chat_answer_feedback

**Bảng A.31. Cấu trúc bảng `chat_answer_feedback`.** Lớp `ChatAnswerFeedback`. Nguồn: [backend/app/models/database.py:538](../backend/app/models/database.py#L538). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `conversation_id` | `Uuid(as_uuid=True)` | `nullable=True; ForeignKey('chat_conversations.id', ondelete='CASCADE')` | ID hội thoại; xem cột FK để phân biệt liên kết logic |
| `chat_history_id` | `Integer` | `nullable=False; ForeignKey('chat_history.id', ondelete='CASCADE')` | Lượt chat được góp ý |
| `rating` | `String(12)` | `nullable=False` | Đánh giá |
| `comment` | `String(1000)` | `nullable=False; default=''` | Bình luận |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |
| `updated_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now(); onupdate=func.now()` | Thời điểm cập nhật |

Ràng buộc cấp bảng/index: `(UniqueConstraint('user_id', 'chat_history_id', name='uq_chat_answer_feedback_owner'), CheckConstraint("rating IN ('helpful', 'incorrect')", name='ck_chat_answer_feedback_rating'), Index('ix_chat_answer_feedback_user_time', 'user_id', 'updated_at'))`.

### A.32. kanji_writing_attempts

**Bảng A.32. Cấu trúc bảng `kanji_writing_attempts`.** Lớp `KanjiWritingAttempt`. Nguồn: [backend/app/models/database.py:555](../backend/app/models/database.py#L555). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `attempt_key` | `String(36)` | `nullable=False` | Khóa lượt luyện viết logic |
| `kanji` | `String(1)` | `nullable=False` | Chữ Kanji mục tiêu |
| `jlpt_level` | `String(2)` | `nullable=False` | Cấp JLPT |
| `mode` | `String(12)` | `nullable=False` | Chế độ xử lý/học |
| `result` | `JSON` | `nullable=False` | Kết quả JSON |
| `elapsed_seconds` | `Integer` | `nullable=False; default=0` | Thời gian tính giây |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |

Ràng buộc cấp bảng/index: `(UniqueConstraint('user_id', 'attempt_key', name='uq_kanji_writing_attempt_key'), Index('ix_kanji_writing_user_time', 'user_id', 'created_at'))`.

### A.33. kanji_writing_reports

**Bảng A.33. Cấu trúc bảng `kanji_writing_reports`.** Lớp `KanjiWritingReport`. Nguồn: [backend/app/models/database.py:572](../backend/app/models/database.py#L572). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `report_key` | `String(36)` | `nullable=False` | Khóa báo cáo chấm sai |
| `attempt_key` | `String(36)` | `nullable=False` | Khóa lượt luyện viết logic |
| `kanji` | `String(1)` | `nullable=False` | Chữ Kanji mục tiêu |
| `strokes` | `JSON` | `nullable=False` | Dữ liệu nét JSON |
| `result` | `JSON` | `nullable=False` | Kết quả JSON |
| `comment` | `String(2000)` | `nullable=False; default=''` | Bình luận |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |

Ràng buộc cấp bảng/index: `(UniqueConstraint('user_id', 'report_key', name='uq_kanji_writing_report_key'), Index('ix_kanji_writing_report_user_time', 'user_id', 'created_at'))`.

### A.34. learning_sessions

**Bảng A.34. Cấu trúc bảng `learning_sessions`.** Lớp `LearningSession`. Nguồn: [backend/app/models/database.py:589](../backend/app/models/database.py#L589). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK; index=True` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id')` | Chủ tài khoản |
| `session_type` | `String` | `nullable=False` | Loại phiên |
| `topic` | `String` | `nullable=True (mặc định)` | Chủ đề |
| `practice_metadata` | `JSON` | `nullable=True` | Metadata phiên học |
| `difficulty_level` | `String` | `nullable=True (mặc định)` | Cấp độ khó |
| `duration_minutes` | `Integer` | `nullable=True (mặc định)` | Thời lượng phút |
| `questions_answered` | `Integer` | `nullable=True (mặc định); default=0` | Số câu trả lời |
| `correct_answers` | `Integer` | `nullable=True (mặc định); default=0` | Số câu đúng |
| `created_at` | `DateTime(timezone=True)` | `nullable=True (mặc định); server_default=func.now()` | Thời điểm tạo |
| `completed_at` | `DateTime(timezone=True)` | `nullable=True (mặc định)` | Thời điểm hoàn thành |

### A.35. grammar_translation_reports

**Bảng A.35. Cấu trúc bảng `grammar_translation_reports`.** Lớp `GrammarTranslationReport`. Nguồn: [backend/app/models/database.py:608](../backend/app/models/database.py#L608). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE'); index=True` | Chủ tài khoản |
| `text` | `Text` | `nullable=False` | Văn bản đầu vào |
| `translation` | `Text` | `nullable=False` | Bản dịch |
| `comment` | `String(1000)` | `nullable=False; default=''` | Bình luận |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |

### A.36. grammar_generated_sets

**Bảng A.36. Cấu trúc bảng `grammar_generated_sets`.** Lớp `GrammarGeneratedSet`. Nguồn: [backend/app/models/database.py:618](../backend/app/models/database.py#L618). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE'); index=True` | Chủ tài khoản |
| `title` | `String(120)` | `nullable=False` | Tiêu đề |
| `jlpt_level` | `String(2)` | `nullable=False` | Cấp JLPT |
| `question_ids` | `JSON` | `nullable=False; default=list` | Danh sách ID câu hỏi logic trong JSON |
| `question_types` | `JSON` | `nullable=False; default=list` | Các loại câu hỏi |
| `report` | `JSON` | `nullable=False; default=dict` | Báo cáo sinh bài JSON |
| `last_session_id` | `Integer` | `nullable=True; ForeignKey('learning_sessions.id', ondelete='SET NULL')` | Phiên học gần nhất |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |

### A.37. voice_conversations

**Bảng A.37. Cấu trúc bảng `voice_conversations`.** Lớp `VoiceConversation`. Nguồn: [backend/app/models/database.py:631](../backend/app/models/database.py#L631). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Uuid(as_uuid=True)` | `nullable=False (PK); PK; default=uuid.uuid4` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE'); index=True` | Chủ tài khoản |
| `scenario_id` | `String(80)` | `nullable=False` | ID kịch bản |
| `jlpt_level` | `String(2)` | `nullable=False` | Cấp JLPT |
| `status` | `String(20)` | `nullable=False; default='active'; server_default='active'` | Trạng thái nghiệp vụ |
| `started_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm bắt đầu |
| `ended_at` | `DateTime(timezone=True)` | `nullable=True` | Thời điểm kết thúc |
| `summary` | `JSON` | `nullable=True` | Tóm tắt JSON |

### A.38. listening_lessons

**Bảng A.38. Cấu trúc bảng `listening_lessons`.** Lớp `ListeningLesson`. Nguồn: [backend/app/models/database.py:644](../backend/app/models/database.py#L644). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `title` | `String(200)` | `nullable=False` | Tiêu đề |
| `jlpt_level` | `String(2)` | `nullable=False; index=True` | Cấp JLPT |
| `topic` | `String(80)` | `nullable=False; index=True` | Chủ đề |
| `description` | `Text` | `nullable=True` | Mô tả |
| `segments` | `JSON` | `nullable=False` | Đoạn lời thoại và mốc thời gian JSON |
| `audio_path` | `String(255)` | `nullable=True` | Đường dẫn audio |
| `duration_ms` | `Integer` | `nullable=False; default=0; server_default='0'` | Thời lượng mili giây |
| `source` | `String(20)` | `nullable=False; default='seed'; server_default='seed'` | Nguồn dữ liệu |
| `is_published` | `Boolean` | `nullable=False; default=False; server_default='false'` | Cờ công bố |
| `created_by` | `Integer` | `nullable=True; ForeignKey('users.id', ondelete='SET NULL')` | Tài khoản tạo |
| `source_document_id` | `Integer` | `nullable=True; ForeignKey('documents.id', ondelete='SET NULL'); index=True` | Tài liệu nguồn |
| `video_url` | `String(500)` | `nullable=True` | Đường dẫn video |
| `video_provider` | `String(20)` | `nullable=True` | Nhà cung cấp video |
| `video_id` | `String(64)` | `nullable=True` | ID video |
| `source_note` | `Text` | `nullable=True` | Ghi chú nguồn |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |

### A.39. listening_attempts

**Bảng A.39. Cấu trúc bảng `listening_attempts`.** Lớp `ListeningAttempt`. Nguồn: [backend/app/models/database.py:666](../backend/app/models/database.py#L666). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE'); index=True` | Chủ tài khoản |
| `lesson_id` | `Integer` | `nullable=False; ForeignKey('listening_lessons.id', ondelete='CASCADE'); index=True` | Bài học liên quan |
| `mode` | `String(20)` | `nullable=False` | Chế độ xử lý/học |
| `score` | `Float` | `nullable=False` | Điểm |
| `details` | `JSON` | `nullable=True` | Chi tiết kết quả JSON |
| `duration_ms` | `Integer` | `nullable=False; default=0; server_default='0'` | Thời lượng mili giây |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |

Ràng buộc cấp bảng/index: `(CheckConstraint("mode IN ('dictation', 'comprehension', 'cloze')", name='ck_listening_attempts_mode'), Index('ix_listening_attempts_user_created', 'user_id', 'created_at'))`.

### A.40. auth_sessions

**Bảng A.40. Cấu trúc bảng `auth_sessions`.** Lớp `AuthSession`. Nguồn: [backend/app/models/database.py:683](../backend/app/models/database.py#L683). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `String(64)` | `nullable=False (PK); PK` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE'); index=True` | Chủ tài khoản |
| `refresh_hash` | `String(64)` | `nullable=False` | Hash refresh credential; không lưu secret thuần |
| `expires_at` | `DateTime(timezone=True)` | `nullable=False` | Thời hạn tuyệt đối |
| `revoked` | `Boolean` | `nullable=False; default=False; server_default='false'` | Cờ thu hồi |

### A.41. documents

**Bảng A.41. Cấu trúc bảng `documents`.** Lớp `Document`. Nguồn: [backend/app/models/database.py:692](../backend/app/models/database.py#L692). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK; index=True` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=True; ForeignKey('users.id', ondelete='CASCADE'); index=True` | Chủ tài khoản |
| `scope` | `String(12)` | `nullable=False; index=True; default=lambda context: 'personal' if context.get_current_parameters().get('user_id') is not None else 'system'; server_default='system'` | Phạm vi system/personal |
| `title` | `String` | `nullable=False` | Tiêu đề |
| `content` | `Text` | `nullable=False` | Nội dung |
| `document_type` | `String` | `nullable=False` | Loại tài liệu |
| `jlpt_level` | `String` | `nullable=True (mặc định)` | Cấp JLPT |
| `tags` | `JSON` | `nullable=True (mặc định); default=list` | Các nhãn |
| `source_url` | `String` | `nullable=True (mặc định)` | URL nguồn |
| `created_at` | `DateTime(timezone=True)` | `nullable=True (mặc định); server_default=func.now()` | Thời điểm tạo |
| `updated_at` | `DateTime(timezone=True)` | `nullable=True (mặc định); onupdate=func.now()` | Thời điểm cập nhật |
| `embedding_id` | `String` | `nullable=True (mặc định)` | ID embedding tham chiếu |
| `chunk_index` | `Integer` | `nullable=True (mặc định); default=0` | Chỉ số phần tài liệu |

Ràng buộc cấp bảng/index: `(CheckConstraint("(scope = 'system' AND user_id IS NULL) OR (scope = 'personal' AND user_id IS NOT NULL)", name='ck_documents_scope_owner'),)`.

### A.42. grammar_rules

**Bảng A.42. Cấu trúc bảng `grammar_rules`.** Lớp `GrammarRule`. Nguồn: [backend/app/models/database.py:713](../backend/app/models/database.py#L713). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK; index=True` | Định danh bản ghi |
| `rule_name` | `String` | `nullable=False` | Tên quy tắc |
| `japanese_pattern` | `String` | `nullable=False` | Mẫu ngữ pháp Nhật |
| `meaning` | `Text` | `nullable=False` | Ý nghĩa |
| `usage_notes` | `Text` | `nullable=True (mặc định)` | Cách dùng |
| `examples` | `JSON` | `nullable=True (mặc định); default=list` | Ví dụ JSON |
| `jlpt_level` | `String` | `nullable=False` | Cấp JLPT |
| `difficulty_score` | `Float` | `nullable=True (mặc định); default=0.0` | Điểm độ khó |
| `created_at` | `DateTime(timezone=True)` | `nullable=True (mặc định); server_default=func.now()` | Thời điểm tạo |

### A.43. grammar_lessons

**Bảng A.43. Cấu trúc bảng `grammar_lessons`.** Lớp `GrammarLesson`. Nguồn: [backend/app/models/database.py:727](../backend/app/models/database.py#L727). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK` | Định danh bản ghi |
| `source_key` | `String(160)` | `nullable=False; unique=True` | Khóa nguồn |
| `grammar_rule_id` | `Integer` | `nullable=False; ForeignKey('grammar_rules.id', ondelete='RESTRICT'); unique=True` | Quy tắc liên quan |
| `jlpt_level` | `String(2)` | `nullable=False; index=True` | Cấp JLPT |
| `sort_order` | `Integer` | `nullable=False` | Thứ tự |
| `formation` | `Text` | `nullable=False` | Cấu trúc ngữ pháp |
| `meaning` | `Text` | `nullable=False` | Ý nghĩa |
| `usage_notes` | `Text` | `nullable=False; default=''` | Cách dùng |
| `examples` | `JSON` | `nullable=False; default=list` | Ví dụ JSON |
| `common_errors` | `JSON` | `nullable=False; default=list` | Lỗi thường gặp JSON |
| `comparisons` | `JSON` | `nullable=False; default=list` | Đối chiếu mẫu JSON |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |
| `updated_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now(); onupdate=func.now()` | Thời điểm cập nhật |

### A.44. grammar_lesson_progress

**Bảng A.44. Cấu trúc bảng `grammar_lesson_progress`.** Lớp `GrammarLessonProgress`. Nguồn: [backend/app/models/database.py:745](../backend/app/models/database.py#L745). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `user_id` | `Integer` | `nullable=False (PK); PK; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `lesson_id` | `Integer` | `nullable=False (PK); PK; ForeignKey('grammar_lessons.id', ondelete='CASCADE')` | Bài học liên quan |
| `status` | `String(16)` | `nullable=False; default='studied'; server_default='studied'` | Trạng thái nghiệp vụ |
| `updated_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now(); onupdate=func.now()` | Thời điểm cập nhật |

Ràng buộc cấp bảng/index: `(CheckConstraint("status IN ('studied', 'mastered')", name='ck_grammar_lesson_progress_status'),)`.

### A.45. grammar_questions

**Bảng A.45. Cấu trúc bảng `grammar_questions`.** Lớp `GrammarQuestion`. Nguồn: [backend/app/models/database.py:754](../backend/app/models/database.py#L754). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK; index=True` | Định danh bản ghi |
| `grammar_rule_id` | `Integer` | `nullable=True; ForeignKey('grammar_rules.id', ondelete='SET NULL')` | Quy tắc liên quan |
| `jlpt_level` | `String(2)` | `nullable=False` | Cấp JLPT |
| `question_type` | `String(20)` | `nullable=False` | Loại câu hỏi |
| `prompt` | `Text` | `nullable=False` | Nội dung câu hỏi/chỉ dẫn |
| `payload` | `JSON` | `nullable=False; default=dict` | Nội dung có cấu trúc JSON |
| `correct_answer` | `JSON` | `nullable=False` | Đáp án chuẩn |
| `accepted_answers` | `JSON` | `nullable=True (mặc định)` | Các đáp án chấp nhận |
| `explanation_vi` | `Text` | `nullable=False` | Lời giải tiếng Việt |
| `examples` | `JSON` | `nullable=False; default=list` | Ví dụ JSON |
| `source` | `String(10)` | `nullable=False; default='manual'` | Nguồn dữ liệu |
| `is_active` | `Boolean` | `nullable=False; default=True; server_default='true'` | Trạng thái hoạt động |
| `created_by_user_id` | `Integer` | `nullable=True; ForeignKey('users.id', ondelete='SET NULL')` | Tài khoản tạo |
| `source_document_id` | `Integer` | `nullable=True; ForeignKey('documents.id', ondelete='SET NULL'); index=True` | Tài liệu nguồn |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |

Ràng buộc cấp bảng/index: `(CheckConstraint("question_type IN ('fill_blank', 'reorder', 'true_false', 'conjugation')", name='ck_grammar_question_type'), CheckConstraint("source IN ('seed', 'ai', 'manual')", name='ck_grammar_question_source'), UniqueConstraint('question_type', 'prompt', name='uq_grammar_question_type_prompt'), Index('ix_grammar_questions_bank', 'jlpt_level', 'question_type', 'grammar_rule_id'))`.

### A.46. grammar_practice_attempts

**Bảng A.46. Cấu trúc bảng `grammar_practice_attempts`.** Lớp `GrammarPracticeAttempt`. Nguồn: [backend/app/models/database.py:781](../backend/app/models/database.py#L781). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK; index=True` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE'); index=True` | Chủ tài khoản |
| `learning_session_id` | `Integer` | `nullable=False; ForeignKey('learning_sessions.id', ondelete='CASCADE')` | Phiên học liên quan |
| `question_id` | `Integer` | `nullable=True; ForeignKey('grammar_questions.id', ondelete='SET NULL')` | Câu hỏi liên quan |
| `grammar_rule_id` | `Integer` | `nullable=True; ForeignKey('grammar_rules.id', ondelete='SET NULL')` | Quy tắc liên quan |
| `jlpt_level` | `String(2)` | `nullable=False` | Cấp JLPT |
| `question_type` | `String(20)` | `nullable=False` | Loại câu hỏi |
| `user_answer` | `JSON` | `nullable=False` | Đáp án người học |
| `is_correct` | `Boolean` | `nullable=False` | Đúng/sai |
| `time_spent_ms` | `Integer` | `nullable=False; default=0` | Thời gian làm mili giây |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |

Ràng buộc cấp bảng/index: `(Index('ix_grammar_practice_attempts_user_created', 'user_id', 'created_at'),)`.

### A.47. kanji

**Bảng A.47. Cấu trúc bảng `kanji`.** Lớp `Kanji`. Nguồn: [backend/app/models/database.py:800](../backend/app/models/database.py#L800). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK; index=True` | Định danh bản ghi |
| `character` | `String(1)` | `nullable=False; unique=True; index=True` | Ký tự Kanji |
| `meaning_vi` | `Text` | `nullable=False` | Nghĩa tiếng Việt |
| `jlpt_level` | `String(2)` | `nullable=False; index=True` | Cấp JLPT |
| `stroke_count` | `Integer` | `nullable=True (mặc định)` | Số nét |
| `created_at` | `DateTime(timezone=True)` | `nullable=True (mặc định); server_default=func.now()` | Thời điểm tạo |
| `updated_at` | `DateTime(timezone=True)` | `nullable=True (mặc định); onupdate=func.now()` | Thời điểm cập nhật |

Ràng buộc cấp bảng/index: `(CheckConstraint('char_length(character) = 1', name='ck_kanji_single_character'), CheckConstraint("jlpt_level IN ('N5', 'N4', 'N3', 'N2', 'N1')", name='ck_kanji_jlpt_level'))`.

### A.48. kanji_readings

**Bảng A.48. Cấu trúc bảng `kanji_readings`.** Lớp `KanjiReading`. Nguồn: [backend/app/models/database.py:830](../backend/app/models/database.py#L830). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK; index=True` | Định danh bản ghi |
| `kanji_id` | `Integer` | `nullable=False; ForeignKey('kanji.id', ondelete='CASCADE'); index=True` | Bản ghi Kanji liên quan |
| `reading_type` | `String(10)` | `nullable=False; index=True` | Loại cách đọc |
| `reading` | `String` | `nullable=False; index=True` | Cách đọc |
| `romaji` | `String` | `nullable=True (mặc định)` | Phiên âm Latin |
| `created_at` | `DateTime(timezone=True)` | `nullable=True (mặc định); server_default=func.now()` | Thời điểm tạo |

Ràng buộc cấp bảng/index: `(UniqueConstraint('kanji_id', 'reading_type', 'reading', name='uq_kanji_reading'), CheckConstraint("reading_type IN ('onyomi', 'kunyomi')", name='ck_kanji_reading_type'))`.

### A.49. kanji_examples

**Bảng A.49. Cấu trúc bảng `kanji_examples`.** Lớp `KanjiExample`. Nguồn: [backend/app/models/database.py:847](../backend/app/models/database.py#L847). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK; index=True` | Định danh bản ghi |
| `kanji_id` | `Integer` | `nullable=False; ForeignKey('kanji.id', ondelete='CASCADE'); index=True` | Bản ghi Kanji liên quan |
| `sentence` | `Text` | `nullable=False` | Câu ví dụ |
| `reading` | `Text` | `nullable=False` | Cách đọc |
| `romaji` | `Text` | `nullable=True (mặc định)` | Phiên âm Latin |
| `meaning_vi` | `Text` | `nullable=True (mặc định)` | Nghĩa tiếng Việt |
| `created_at` | `DateTime(timezone=True)` | `nullable=True (mặc định); server_default=func.now()` | Thời điểm tạo |

### A.50. vocabulary

**Bảng A.50. Cấu trúc bảng `vocabulary`.** Lớp `Vocabulary`. Nguồn: [backend/app/models/database.py:861](../backend/app/models/database.py#L861). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK; index=True` | Định danh bản ghi |
| `japanese_word` | `String` | `nullable=False; index=True` | Từ tiếng Nhật |
| `reading` | `String` | `nullable=False; index=True` | Cách đọc |
| `romaji` | `String` | `nullable=True (mặc định)` | Phiên âm Latin |
| `meaning` | `Text` | `nullable=False` | Ý nghĩa |
| `meaning_en` | `Text` | `nullable=True (mặc định)` | Nghĩa tiếng Anh |
| `meaning_vi_status` | `String(12)` | `nullable=False; default='reviewed'; server_default='reviewed'` | Trạng thái nghĩa Việt |
| `meaning_vi_source` | `String(80)` | `nullable=False; default='legacy'; server_default='legacy'` | Nguồn nghĩa Việt |
| `source` | `String(40)` | `nullable=True (mặc định)` | Nguồn dữ liệu |
| `source_id` | `String(100)` | `nullable=True (mặc định)` | ID nguồn, có thể là liên kết logic |
| `jmdict_id` | `BigInteger` | `nullable=True (mặc định); index=True` | ID JMdict |
| `dataset_version` | `String(120)` | `nullable=True (mặc định)` | Phiên bản tập dữ liệu |
| `source_metadata` | `JSON` | `nullable=True (mặc định); default=dict` | Metadata nguồn JSON |
| `search_text` | `Text` | `nullable=False; default=''; server_default=''` | Văn bản tìm kiếm chuẩn hóa |
| `translation_attempted_at` | `DateTime(timezone=True)` | `nullable=True (mặc định)` | Lần thử dịch cuối |
| `part_of_speech` | `String` | `nullable=True (mặc định)` | Từ loại |
| `jlpt_level` | `String` | `nullable=False; index=True` | Cấp JLPT |
| `example_sentences` | `JSON` | `nullable=True (mặc định); default=list` | Câu ví dụ JSON |
| `created_at` | `DateTime(timezone=True)` | `nullable=True (mặc định); server_default=func.now()` | Thời điểm tạo |
| `updated_at` | `DateTime(timezone=True)` | `nullable=True (mặc định); onupdate=func.now()` | Thời điểm cập nhật |

Ràng buộc cấp bảng/index: `(UniqueConstraint('japanese_word', 'reading', name='uq_vocabulary_word_reading'), CheckConstraint("jlpt_level IN ('N5', 'N4', 'N3', 'N2', 'N1')", name='ck_vocabulary_jlpt_level'), Index('uq_vocabulary_source_id', 'source', 'source_id', unique=True), Index('ix_vocabulary_level_pos', 'jlpt_level', 'part_of_speech'), Index('ix_vocabulary_romaji', 'romaji'))`.

### A.51. vocabulary_kanji

**Bảng A.51. Cấu trúc bảng `vocabulary_kanji`.** Lớp `VocabularyKanji`. Nguồn: [backend/app/models/database.py:907](../backend/app/models/database.py#L907). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Integer` | `nullable=False (PK); PK; index=True` | Định danh bản ghi |
| `vocabulary_id` | `Integer` | `nullable=False; ForeignKey('vocabulary.id', ondelete='CASCADE'); index=True` | Từ vựng liên quan |
| `kanji_id` | `Integer` | `nullable=False; ForeignKey('kanji.id', ondelete='RESTRICT'); index=True` | Bản ghi Kanji liên quan |
| `position_in_word` | `Integer` | `nullable=False` | Vị trí chữ trong từ |

Ràng buộc cấp bảng/index: `(UniqueConstraint('vocabulary_id', 'kanji_id', 'position_in_word', name='uq_vocabulary_kanji_position'), CheckConstraint('position_in_word > 0', name='ck_vocabulary_kanji_position_positive'))`.

### A.52. internship_profiles

**Bảng A.52. Cấu trúc bảng `internship_profiles`.** Lớp `InternshipProfile`. Nguồn: [backend/app/models/database.py:928](../backend/app/models/database.py#L928). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `user_id` | `Integer` | `nullable=False (PK); PK; ForeignKey('users.id', ondelete='CASCADE')` | Chủ tài khoản |
| `current_industry` | `String(50)` | `nullable=False; default='it'; server_default='it'` | Ngành hiện tại |
| `current_level` | `Integer` | `nullable=False; default=1; server_default='1'` | Cấp trong mô phỏng |
| `exp_points` | `Integer` | `nullable=False; default=0; server_default='0'` | Điểm kinh nghiệm |
| `company_name` | `String(120)` | `nullable=False; default='株式会社ネクステック'; server_default='株式会社ネクステック'` | Tên công ty mô phỏng |
| `job_title` | `String(100)` | `nullable=False; default='Thực tập sinh IT mới'; server_default='Thực tập sinh IT mới'` | Chức danh mô phỏng |
| `interview_passed` | `Boolean` | `nullable=False; default=False; server_default='false'` | Cờ đạt phỏng vấn |
| `total_interviews` | `Integer` | `nullable=False; default=0; server_default='0'` | Tổng lượt phỏng vấn |
| `total_scenarios_completed` | `Integer` | `nullable=False; default=0; server_default='0'` | Số kịch bản hoàn thành |
| `manner_score_avg` | `Float` | `nullable=False; default=0.0; server_default='0.0'` | Điểm tác phong trung bình |
| `keigo_score_avg` | `Float` | `nullable=False; default=0.0; server_default='0.0'` | Điểm kính ngữ trung bình |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |
| `updated_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now(); onupdate=func.now()` | Thời điểm cập nhật |

### A.53. internship_sessions

**Bảng A.53. Cấu trúc bảng `internship_sessions`.** Lớp `InternshipSession`. Nguồn: [backend/app/models/database.py:948](../backend/app/models/database.py#L948). Mỗi dòng là một cột ORM.

| Trường | Kiểu | Null / khóa / mặc định | Ý nghĩa |
|---|---|---|---|
| `id` | `Uuid(as_uuid=True)` | `nullable=False (PK); PK; default=uuid.uuid4` | Định danh bản ghi |
| `user_id` | `Integer` | `nullable=False; ForeignKey('users.id', ondelete='CASCADE'); index=True` | Chủ tài khoản |
| `session_type` | `String(20)` | `nullable=False` | Loại phiên |
| `industry` | `String(50)` | `nullable=False` | Ngành nghề |
| `level` | `Integer` | `nullable=False; default=1` | Cấp độ theo module |
| `scenario_id` | `String(80)` | `nullable=False` | ID kịch bản |
| `status` | `String(20)` | `nullable=False; default='in_progress'; server_default='in_progress'` | Trạng thái nghiệp vụ |
| `current_turn` | `Integer` | `nullable=False; default=0; server_default='0'` | Lượt hiện tại |
| `max_turns` | `Integer` | `nullable=False; default=4; server_default='4'` | Giới hạn lượt |
| `overall_score` | `Float` | `nullable=False; default=0.0; server_default='0.0'` | Điểm tổng hợp |
| `grammar_score` | `Float` | `nullable=False; default=0.0; server_default='0.0'` | Điểm ngữ pháp |
| `keigo_score` | `Float` | `nullable=False; default=0.0; server_default='0.0'` | Điểm kính ngữ |
| `manner_score` | `Float` | `nullable=False; default=0.0; server_default='0.0'` | Điểm tác phong |
| `turns_data` | `JSON` | `nullable=False; default=list` | Dữ liệu lượt hội thoại JSON |
| `final_feedback` | `JSON` | `nullable=True` | Phản hồi cuối JSON |
| `offer_letter` | `JSON` | `nullable=True` | Thư đề nghị mô phỏng JSON |
| `created_at` | `DateTime(timezone=True)` | `nullable=False; server_default=func.now()` | Thời điểm tạo |
| `completed_at` | `DateTime(timezone=True)` | `nullable=True` | Thời điểm hoàn thành |

Ràng buộc cấp bảng/index: `(CheckConstraint("session_type IN ('interview', 'workplace')", name='ck_internship_sessions_type'), Index('ix_internship_sessions_user', 'user_id', 'created_at'))`.

## Phụ lục B. Danh mục API toàn bộ router

Danh mục trích tất cả HTTP decorator trong `backend/app/api/`, đối chiếu từng include_router của ứng dụng chính. Alias được ghi cùng handler, kể cả prefix lặp. Quyền là dependency tĩnh, chưa thử runtime. Lỗi chỉ gồm HTTPException trực tiếp; dependency, hàm trợ giúp và service còn có thể phát sinh lỗi khác. Response không có Pydantic được ghi theo khóa return/call quan sát được. Endpoint voice được ghi CHƯA MOUNT. Xem DTO tại Phụ lục C.

### B.1. analysis

**Bảng B.1. API module `analysis`.** Nguồn: [backend/app/api/analysis.py](../backend/app/api/analysis.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `POST /analysis/grammar/report`<br>`POST /api/analysis/grammar/report` | JWT, tài khoản hoạt động | `payload: GrammarTranslationReportRequest` | `{'id', 'status'}; HTTP 201` | `429`; [backend/app/api/analysis.py:21](../backend/app/api/analysis.py#L21) |
| `POST /analysis/grammar`<br>`POST /api/analysis/grammar` | JWT, tài khoản hoạt động | `request: GrammarAnalysisRequest` | `GrammarAnalysisResponse` | `422, 500_INTERNAL_SERVER_ERROR, 503`; [backend/app/api/analysis.py:30](../backend/app/api/analysis.py#L30) |
| `POST /analysis/translate`<br>`POST /api/analysis/translate` | JWT, tài khoản hoạt động | `request: TranslationRequest` | `TranslationResponse` | `400_BAD_REQUEST, 500_INTERNAL_SERVER_ERROR`; [backend/app/api/analysis.py:77](../backend/app/api/analysis.py#L77) |
| `POST /analysis/jlpt-level`<br>`POST /api/analysis/jlpt-level` | JWT, tài khoản hoạt động | `text: str` | `dict` | `500_INTERNAL_SERVER_ERROR`; [backend/app/api/analysis.py:120](../backend/app/api/analysis.py#L120) |

### B.2. auth

**Bảng B.2. API module `auth`.** Nguồn: [backend/app/api/auth.py](../backend/app/api/auth.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `POST /auth/refresh`<br>`POST /api/auth/refresh` | Không khai báo xác thực | `payload: RefreshRequest` | `Token` | `Không ném trực tiếp`; [backend/app/api/auth.py:33](../backend/app/api/auth.py#L33) |
| `POST /auth/logout`<br>`POST /api/auth/logout` | Không khai báo xác thực | `payload: RefreshRequest` | `Không body; HTTP 204` | `Không ném trực tiếp`; [backend/app/api/auth.py:38](../backend/app/api/auth.py#L38) |
| `POST /auth/register`<br>`POST /api/auth/register` | Không khai báo xác thực | `user: UserCreate` | `User; HTTP 201_CREATED` | `400_BAD_REQUEST, 500_INTERNAL_SERVER_ERROR`; [backend/app/api/auth.py:44](../backend/app/api/auth.py#L44) |
| `POST /auth/login`<br>`POST /api/auth/login` | Không khai báo xác thực | `user_credentials: UserLogin` | `Token` | `400_BAD_REQUEST, 401_UNAUTHORIZED`; [backend/app/api/auth.py:89](../backend/app/api/auth.py#L89) |
| `GET /auth/me`<br>`GET /api/auth/me` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `User` | `Không ném trực tiếp`; [backend/app/api/auth.py:114](../backend/app/api/auth.py#L114) |
| `PUT /auth/me`<br>`PUT /api/auth/me` | JWT, tài khoản hoạt động | `user_update: UserUpdate` | `User` | `400_BAD_REQUEST, 403, 404_NOT_FOUND, 500_INTERNAL_SERVER_ERROR`; [backend/app/api/auth.py:122](../backend/app/api/auth.py#L122) |
| `GET /auth/me/export/download`<br>`GET /api/auth/me/export/download` | JWT, tài khoản hoạt động | `format: str = Query('json', pattern='^(json&#124;zip)$')` | `build_archive(...)` | `Không ném trực tiếp`; [backend/app/api/auth.py:179](../backend/app/api/auth.py#L179) |
| `GET /auth/me/export/report`<br>`GET /api/auth/me/export/report` | JWT, tài khoản hoạt động | `language: str = Query('vi', pattern='^(vi&#124;en)$')` | `Response(...)` | `Không ném trực tiếp`; [backend/app/api/auth.py:188](../backend/app/api/auth.py#L188) |
| `GET /auth/me/export`<br>`GET /api/auth/me/export` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `Response động; xem handler/service` | `500_INTERNAL_SERVER_ERROR`; [backend/app/api/auth.py:200](../backend/app/api/auth.py#L200) |
| `POST /auth/me/reset-progress`<br>`POST /api/auth/me/reset-progress` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `{'message', 'reset_items', 'preserved_chat_items', 'preserved_items', 'preserved_reason'}; HTTP 200_OK` | `500_INTERNAL_SERVER_ERROR`; [backend/app/api/auth.py:391](../backend/app/api/auth.py#L391) |
| `DELETE /auth/me`<br>`DELETE /api/auth/me` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `Không body; chroma_service.delete_document, chroma_service.delete_user; HTTP 204_NO_CONTENT` | `500_INTERNAL_SERVER_ERROR`; [backend/app/api/auth.py:444](../backend/app/api/auth.py#L444) |

### B.3. chat

**Bảng B.3. API module `chat`.** Nguồn: [backend/app/api/chat.py](../backend/app/api/chat.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `POST /chat/message`<br>`POST /api/chat/message` | JWT, tài khoản hoạt động | `message: ChatMessage` | `ChatResponse` | `503`; [backend/app/api/chat.py:131](../backend/app/api/chat.py#L131) |
| `GET /chat/history`<br>`GET /api/chat/history` | JWT, tài khoản hoạt động | `limit: int = 50; offset: int = 0` | `List[ChatHistorySchema]` | `Không ném trực tiếp`; [backend/app/api/chat.py:219](../backend/app/api/chat.py#L219) |
| `DELETE /chat/history/{chat_id}`<br>`DELETE /api/chat/history/{chat_id}` | JWT, tài khoản hoạt động | `chat_id: int` | `Không body; HTTP 204_NO_CONTENT` | `404_NOT_FOUND`; [backend/app/api/chat.py:237](../backend/app/api/chat.py#L237) |
| `DELETE /chat/history`<br>`DELETE /api/chat/history` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `Không body; HTTP 204_NO_CONTENT` | `Không ném trực tiếp`; [backend/app/api/chat.py:273](../backend/app/api/chat.py#L273) |
| `GET /chat/search`<br>`GET /api/chat/search` | JWT, tài khoản hoạt động | `query: str; limit: int = 20` | `List[ChatHistorySchema]` | `Không ném trực tiếp`; [backend/app/api/chat.py:291](../backend/app/api/chat.py#L291) |

### B.4. chat_conversations

**Bảng B.4. API module `chat_conversations`.** Nguồn: [backend/app/api/chat_conversations.py](../backend/app/api/chat_conversations.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `GET /chat/conversations`<br>`GET /api/chat/conversations` | JWT, tài khoản hoạt động | `folder_id: Optional[UUID] = None; unfiled: bool = False; pinned_only: bool = False; search: Optional[str] = None; limit: int = Query(30, ge=1, le=100); offset: int = Query(0, ge=0)` | `{'items', 'total', 'limit', 'offset'}` | `Không ném trực tiếp`; [backend/app/api/chat_conversations.py:111](../backend/app/api/chat_conversations.py#L111) |
| `POST /chat/conversations`<br>`POST /api/chat/conversations` | JWT, tài khoản hoạt động | `payload: ChatConversationCreate` | `_conversation_json(...); HTTP 201_CREATED` | `400`; [backend/app/api/chat_conversations.py:154](../backend/app/api/chat_conversations.py#L154) |
| `GET /chat/conversations/{conversation_id}`<br>`GET /api/chat/conversations/{conversation_id}` | JWT, tài khoản hoạt động | `conversation_id: UUID` | `_conversation_json(...)` | `Không ném trực tiếp`; [backend/app/api/chat_conversations.py:178](../backend/app/api/chat_conversations.py#L178) |
| `GET /chat/conversations/{conversation_id}/messages`<br>`GET /api/chat/conversations/{conversation_id}/messages` | JWT, tài khoản hoạt động | `conversation_id: UUID; limit: Optional[int] = Query(default=None, ge=1, le=100); offset: int = Query(0, ge=0)` | `{'items', 'total', 'limit', 'offset', 'has_more'}` | `Không ném trực tiếp`; [backend/app/api/chat_conversations.py:192](../backend/app/api/chat_conversations.py#L192) |
| `PATCH /chat/conversations/{conversation_id}`<br>`PATCH /api/chat/conversations/{conversation_id}` | JWT, tài khoản hoạt động | `conversation_id: UUID; payload: ChatConversationRename` | `_conversation_json(...)` | `Không ném trực tiếp`; [backend/app/api/chat_conversations.py:217](../backend/app/api/chat_conversations.py#L217) |
| `PUT /chat/conversations/{conversation_id}/pin`<br>`PUT /api/chat/conversations/{conversation_id}/pin` | JWT, tài khoản hoạt động | `conversation_id: UUID; payload: ChatConversationPin` | `{'id', 'is_pinned'}` | `Không ném trực tiếp`; [backend/app/api/chat_conversations.py:233](../backend/app/api/chat_conversations.py#L233) |
| `PUT /chat/conversations/{conversation_id}/folder`<br>`PUT /api/chat/conversations/{conversation_id}/folder` | JWT, tài khoản hoạt động | `conversation_id: UUID; payload: ChatConversationFolder` | `{'id', 'folder_id'}` | `Không ném trực tiếp`; [backend/app/api/chat_conversations.py:246](../backend/app/api/chat_conversations.py#L246) |
| `DELETE /chat/conversations/{conversation_id}`<br>`DELETE /api/chat/conversations/{conversation_id}` | JWT, tài khoản hoạt động | `conversation_id: UUID` | `Không body; HTTP 204_NO_CONTENT` | `Không ném trực tiếp`; [backend/app/api/chat_conversations.py:260](../backend/app/api/chat_conversations.py#L260) |
| `GET /chat/folders`<br>`GET /api/chat/folders` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `Response động; xem handler/service` | `Không ném trực tiếp`; [backend/app/api/chat_conversations.py:271](../backend/app/api/chat_conversations.py#L271) |
| `PUT /chat/folders/order`<br>`PUT /api/chat/folders/order` | JWT, tài khoản hoạt động | `payload: ChatFolderOrder` | `{'folder_ids'}` | `400`; [backend/app/api/chat_conversations.py:286](../backend/app/api/chat_conversations.py#L286) |
| `POST /chat/folders`<br>`POST /api/chat/folders` | JWT, tài khoản hoạt động | `payload: ChatFolderCreate` | `{'id', 'name', 'sort_order', 'created_at', 'conversation_count'}; HTTP 201_CREATED` | `400`; [backend/app/api/chat_conversations.py:298](../backend/app/api/chat_conversations.py#L298) |
| `PATCH /chat/folders/{folder_id}`<br>`PATCH /api/chat/folders/{folder_id}` | JWT, tài khoản hoạt động | `folder_id: UUID; payload: ChatFolderUpdate` | `{'id', 'name', 'sort_order'}` | `Không ném trực tiếp`; [backend/app/api/chat_conversations.py:311](../backend/app/api/chat_conversations.py#L311) |
| `DELETE /chat/folders/{folder_id}`<br>`DELETE /api/chat/folders/{folder_id}` | JWT, tài khoản hoạt động | `folder_id: UUID; delete_conversations: bool = Query(False)` | `{'deleted_folder_id', 'deleted_conversations', 'unfiled_conversations'}` | `Không ném trực tiếp`; [backend/app/api/chat_conversations.py:319](../backend/app/api/chat_conversations.py#L319) |

### B.5. chat_feedback

**Bảng B.5. API module `chat_feedback`.** Nguồn: [backend/app/api/chat_feedback.py](../backend/app/api/chat_feedback.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `GET /chat/answers/{message_id}/feedback`<br>`GET /api/chat/answers/{message_id}/feedback` | JWT, tài khoản hoạt động | `message_id: int` | `response(...)` | `Không ném trực tiếp`; [backend/app/api/chat_feedback.py:28](../backend/app/api/chat_feedback.py#L28) |
| `PUT /chat/answers/{message_id}/feedback`<br>`PUT /api/chat/answers/{message_id}/feedback` | JWT, tài khoản hoạt động | `message_id: int; body: FeedbackRequest` | `response(...)` | `Không ném trực tiếp`; [backend/app/api/chat_feedback.py:34](../backend/app/api/chat_feedback.py#L34) |

### B.6. daily

**Bảng B.6. API module `daily`.** Nguồn: [backend/app/api/daily.py](../backend/app/api/daily.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `GET /daily/items/{item_id}/audio`<br>`GET /api/daily/items/{item_id}/audio` | JWT, tài khoản hoạt động | `item_id: int` | `Response(...)` | `Không ném trực tiếp`; [backend/app/api/daily.py:30](../backend/app/api/daily.py#L30) |
| `GET /daily/today`<br>`GET /api/daily/today` | JWT, tài khoản hoạt động | `supports_listening: bool = Query(False)` | `_read_task(...)` | `409`; [backend/app/api/daily.py:102](../backend/app/api/daily.py#L102) |
| `POST /daily/items/{item_id}/answer`<br>`POST /api/daily/items/{item_id}/answer` | JWT, tài khoản hoạt động | `item_id: int; payload: AnswerRequest` | `Response động; xem handler/service` | `404, 409`; [backend/app/api/daily.py:125](../backend/app/api/daily.py#L125) |
| `POST /daily/complete`<br>`POST /api/daily/complete` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `Response động; xem handler/service` | `404, 409`; [backend/app/api/daily.py:178](../backend/app/api/daily.py#L178) |
| `GET /daily/history`<br>`GET /api/daily/history` | JWT, tài khoản hoạt động | `days: int = Query(default=30, ge=1, le=365)` | `Response động; xem handler/service` | `Không ném trực tiếp`; [backend/app/api/daily.py:201](../backend/app/api/daily.py#L201) |

### B.7. dictionary

**Bảng B.7. API module `dictionary`.** Nguồn: [backend/app/api/dictionary.py](../backend/app/api/dictionary.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `GET /dictionary`<br>`GET /api/dictionary` | Không khai báo xác thực | `q: str = Query('', max_length=100); jlpt_level: Optional[JlptLevel] = None; pos: Optional[str] = Query(None, min_length=1, max_length=40, pattern='^[a-zA-Z0-9-]+$'); limit: int = Query(50, ge=1, le=100); offset: int = Query(0, ge=0, le=10000)` | `DictionaryPage` | `Không ném trực tiếp`; [backend/app/api/dictionary.py:22](../backend/app/api/dictionary.py#L22) |
| `GET /dictionary/{word_id}`<br>`GET /api/dictionary/{word_id}` | Không khai báo xác thực | `word_id: int` | `DictionaryEntry` | `Không ném trực tiếp`; [backend/app/api/dictionary.py:30](../backend/app/api/dictionary.py#L30) |
| `POST /dictionary/{word_id}/translation`<br>`POST /api/dictionary/{word_id}/translation` | JWT, tài khoản hoạt động | `word_id: int` | `DictionaryTranslation` | `Không ném trực tiếp`; [backend/app/api/dictionary.py:35](../backend/app/api/dictionary.py#L35) |

### B.8. flashcards

**Bảng B.8. API module `flashcards`.** Nguồn: [backend/app/api/flashcards.py](../backend/app/api/flashcards.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `POST /flashcards/assessments`<br>`POST /api/flashcards/assessments` | JWT, tài khoản hoạt động | `body: AssessmentInput` | `assessments.view(...); assessments.create, assessments.view` | `Không ném trực tiếp`; [backend/app/api/flashcards.py:121](../backend/app/api/flashcards.py#L121) |
| `GET /flashcards/assessments/{key}`<br>`GET /api/flashcards/assessments/{key}` | JWT, tài khoản hoạt động | `key: str` | `assessments.view(...); assessments.owned, assessments.view` | `Không ném trực tiếp`; [backend/app/api/flashcards.py:127](../backend/app/api/flashcards.py#L127) |
| `POST /flashcards/assessments/{key}/submit`<br>`POST /api/flashcards/assessments/{key}/submit` | JWT, tài khoản hoạt động | `key: str; body: AssessmentSubmit` | `assessments.submit(...); assessments.submit` | `Không ném trực tiếp`; [backend/app/api/flashcards.py:133](../backend/app/api/flashcards.py#L133) |
| `DELETE /flashcards/assessments/{key}`<br>`DELETE /api/flashcards/assessments/{key}` | JWT, tài khoản hoạt động | `key: str` | `Không body; assessments.owned, service.lock_owner; HTTP 204` | `Không ném trực tiếp`; [backend/app/api/flashcards.py:139](../backend/app/api/flashcards.py#L139) |
| `GET /flashcards/sessions`<br>`GET /api/flashcards/sessions` | JWT, tài khoản hoạt động | `deck_id: int &#124; None = None; offset: int = Query(0, ge=0); limit: int = Query(20, ge=1, le=100)` | `{'total', 'items'}; service.owned` | `Không ném trực tiếp`; [backend/app/api/flashcards.py:147](../backend/app/api/flashcards.py#L147) |
| `GET /flashcards`<br>`GET /api/flashcards` | JWT, tài khoản hoạt động | `search: str = Query('', max_length=160); level: Level &#124; None = None; topic: str = Query('', max_length=100); sort: Literal['recent', 'name', 'progress'] = 'recent'; offset: int = Query(0, ge=0); limit: int = Query(20, ge=1, le=100)` | `{'items', 'total'}; service.normalized` | `Không ném trực tiếp`; [backend/app/api/flashcards.py:157](../backend/app/api/flashcards.py#L157) |
| `POST /flashcards`<br>`POST /api/flashcards` | JWT, tài khoản hoạt động | `body: DeckInput` | `service.deck_data(...); service.create_deck, service.deck_data, service.lock_owner` | `Không ném trực tiếp`; [backend/app/api/flashcards.py:179](../backend/app/api/flashcards.py#L179) |
| `POST /flashcards/import/preview`<br>`POST /api/flashcards/import/preview` | JWT, tài khoản hoạt động | `body: TextInput` | `service.parse_text(...); service.parse_text` | `Không ném trực tiếp`; [backend/app/api/flashcards.py:187](../backend/app/api/flashcards.py#L187) |
| `POST /flashcards/transfer`<br>`POST /api/flashcards/transfer` | JWT, tài khoản hoạt động | `body: TransferInput` | `{'items'}; service.create_deck, service.digest, service.lock_owner` | `Không ném trực tiếp`; [backend/app/api/flashcards.py:192](../backend/app/api/flashcards.py#L192) |
| `POST /flashcards/quick-create`<br>`POST /api/flashcards/quick-create` | JWT, tài khoản hoạt động | `body: QuickInput` | `service.deck_data(...); service.create_deck, service.deck_data, service.lock_owner` | `422`; [backend/app/api/flashcards.py:208](../backend/app/api/flashcards.py#L208) |
| `GET /flashcards/queue`<br>`GET /api/flashcards/queue` | JWT, tài khoản hoạt động | `deck_id: int &#124; None = None; starred: bool = False; limit: int = Query(100, ge=1, le=500)` | `{'items', 'total', 'limit'}; service.card_data, service.now, service.owned` | `Không ném trực tiếp`; [backend/app/api/flashcards.py:225](../backend/app/api/flashcards.py#L225) |
| `GET /flashcards/stats`<br>`GET /api/flashcards/stats` | JWT, tài khoản hoạt động | `deck_id: int &#124; None = None` | `{'review_streak'}; service.now, service.now().date, service.owned, service.summary` | `Không ném trực tiếp`; [backend/app/api/flashcards.py:239](../backend/app/api/flashcards.py#L239) |
| `POST /flashcards/reviews`<br>`POST /api/flashcards/reviews` | JWT, tài khoản hoạt động | `body: ReviewInput` | `{'session_id', 'replayed'}; service.digest, service.lock_owner, service.now, service.schedule` | `404, 409, 422`; [backend/app/api/flashcards.py:258](../backend/app/api/flashcards.py#L258) |
| `GET /flashcards/{deck_id}`<br>`GET /api/flashcards/{deck_id}` | JWT, tài khoản hoạt động | `deck_id: int` | `service.deck_data(...); service.deck_data, service.owned` | `Không ném trực tiếp`; [backend/app/api/flashcards.py:284](../backend/app/api/flashcards.py#L284) |
| `PUT /flashcards/{deck_id}`<br>`PUT /api/flashcards/{deck_id}` | JWT, tài khoản hoạt động | `deck_id: int; body: DeckInput` | `service.deck_data(...); service.deck_data, service.lock_owner, service.owned, service.replace_cards` | `Không ném trực tiếp`; [backend/app/api/flashcards.py:289](../backend/app/api/flashcards.py#L289) |
| `DELETE /flashcards/{deck_id}`<br>`DELETE /api/flashcards/{deck_id}` | JWT, tài khoản hoạt động | `deck_id: int` | `Không body; service.delete_deck, service.lock_owner, service.owned; HTTP 204` | `Không ném trực tiếp`; [backend/app/api/flashcards.py:297](../backend/app/api/flashcards.py#L297) |
| `POST /flashcards/{deck_id}/duplicate`<br>`POST /api/flashcards/{deck_id}/duplicate` | JWT, tài khoản hoạt động | `deck_id: int` | `service.deck_data(...); service.card_rows, service.create_deck, service.deck_data, service.lock_owner, service.owned` | `Không ném trực tiếp`; [backend/app/api/flashcards.py:302](../backend/app/api/flashcards.py#L302) |
| `PUT /flashcards/{deck_id}/cards`<br>`PUT /api/flashcards/{deck_id}/cards` | JWT, tài khoản hoạt động | `deck_id: int; body: CardsInput` | `service.deck_data(...); service.deck_data, service.lock_owner, service.owned, service.replace_cards` | `Không ném trực tiếp`; [backend/app/api/flashcards.py:310](../backend/app/api/flashcards.py#L310) |
| `POST /flashcards/{deck_id}/cards`<br>`POST /api/flashcards/{deck_id}/cards` | JWT, tài khoản hoạt động | `deck_id: int; body: CardInput` | `service.deck_data(...); service.deck_data, service.lock_owner, service.owned, service.replace_cards` | `Không ném trực tiếp`; [backend/app/api/flashcards.py:320](../backend/app/api/flashcards.py#L320) |
| `PUT /flashcards/{deck_id}/cards/reorder`<br>`PUT /api/flashcards/{deck_id}/cards/reorder` | JWT, tài khoản hoạt động | `deck_id: int; body: OrderInput` | `service.deck_data(...); service.deck_data, service.lock_owner, service.owned, service.replace_cards` | `422`; [backend/app/api/flashcards.py:327](../backend/app/api/flashcards.py#L327) |
| `PUT /flashcards/{deck_id}/cards/{card_id}`<br>`PUT /api/flashcards/{deck_id}/cards/{card_id}` | JWT, tài khoản hoạt động | `deck_id: int; card_id: int; body: CardInput` | `service.deck_data(...); service.deck_data, service.lock_owner, service.owned, service.replace_cards` | `404`; [backend/app/api/flashcards.py:335](../backend/app/api/flashcards.py#L335) |
| `DELETE /flashcards/{deck_id}/cards/{card_id}`<br>`DELETE /api/flashcards/{deck_id}/cards/{card_id}` | JWT, tài khoản hoạt động | `deck_id: int; card_id: int` | `Không body; service.lock_owner, service.owned, service.replace_cards; HTTP 204` | `404`; [backend/app/api/flashcards.py:343](../backend/app/api/flashcards.py#L343) |
| `PUT /flashcards/{deck_id}/cards/{card_id}/star`<br>`PUT /api/flashcards/{deck_id}/cards/{card_id}/star` | JWT, tài khoản hoạt động | `deck_id: int; card_id: int; body: StarInput` | `service.progress_data(...); service.lock_owner, service.owned, service.progress_data` | `404`; [backend/app/api/flashcards.py:351](../backend/app/api/flashcards.py#L351) |
| `GET /flashcards/{deck_id}/export`<br>`GET /api/flashcards/{deck_id}/export` | JWT, tài khoản hoạt động | `deck_id: int; format: Literal['text', 'csv'] = 'csv'` | `Response(...); service.card_rows, service.owned` | `Không ném trực tiếp`; [backend/app/api/flashcards.py:360](../backend/app/api/flashcards.py#L360) |

### B.9. game

**Bảng B.9. API module `game`.** Nguồn: [backend/app/api/game.py](../backend/app/api/game.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `GET /game/quiz`<br>`GET /api/game/quiz` | Không khai báo xác thực | `Không tham số nghiệp vụ` | `game_service.generate_quiz(...)` | `Không ném trực tiếp`; [backend/app/api/game.py:220](../backend/app/api/game.py#L220) |
| `POST /game/quiz/create`<br>`POST /api/game/quiz/create` | Không khai báo xác thực | `data: QuizCreateRequest` | `game_service.create_quiz(...)` | `Không ném trực tiếp`; [backend/app/api/game.py:226](../backend/app/api/game.py#L226) |
| `POST /game/quiz/upload`<br>`POST /api/game/quiz/upload` | Không khai báo xác thực | `file: UploadFile = File(...)` | `{'questions', 'file_name'}` | `400`; [backend/app/api/game.py:232](../backend/app/api/game.py#L232) |
| `POST /game/quiz/submit`<br>`POST /api/game/quiz/submit` | Không khai báo xác thực | `data: AnswerRequest` | `{'correct', 'message'}` | `Không ném trực tiếp`; [backend/app/api/game.py:245](../backend/app/api/game.py#L245) |
| `GET /game/flashcard`<br>`GET /api/game/flashcard` | Không khai báo xác thực | `Không tham số nghiệp vụ` | `{'cards'}` | `Không ném trực tiếp`; [backend/app/api/game.py:257](../backend/app/api/game.py#L257) |
| `POST /game/flashcard/create`<br>`POST /api/game/flashcard/create` | Không khai báo xác thực | `data: FlashcardCreate` | `{'message', 'cards'}` | `Không ném trực tiếp`; [backend/app/api/game.py:266](../backend/app/api/game.py#L266) |
| `POST /game/flashcard/import`<br>`POST /api/game/flashcard/import` | Không khai báo xác thực | `file: UploadFile = File(...)` | `{'cards', 'file_name'}` | `400`; [backend/app/api/game.py:272](../backend/app/api/game.py#L272) |

### B.10. grammar_lessons

**Bảng B.10. API module `grammar_lessons`.** Nguồn: [backend/app/api/grammar_lessons.py](../backend/app/api/grammar_lessons.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `GET /grammar-lessons`<br>`GET /api/grammar-lessons` | JWT, tài khoản hoạt động | `level: Level; status: Literal['not_started', 'studied', 'mastered'] &#124; None = None; language: Literal['vi', 'en'] &#124; None = None` | `{'items'}` | `Không ném trực tiếp`; [backend/app/api/grammar_lessons.py:26](../backend/app/api/grammar_lessons.py#L26) |
| `GET /grammar-lessons/next`<br>`GET /api/grammar-lessons/next` | JWT, tài khoản hoạt động | `level: Level; language: Literal['vi', 'en'] &#124; None = None` | `{'lesson'}` | `Không ném trực tiếp`; [backend/app/api/grammar_lessons.py:36](../backend/app/api/grammar_lessons.py#L36) |
| `GET /grammar-lessons/{lesson_id}`<br>`GET /api/grammar-lessons/{lesson_id}` | JWT, tài khoản hoạt động | `lesson_id: int; language: Literal['vi', 'en'] &#124; None = None` | `localize_lesson(...)` | `404`; [backend/app/api/grammar_lessons.py:42](../backend/app/api/grammar_lessons.py#L42) |
| `PUT /grammar-lessons/{lesson_id}/progress`<br>`PUT /api/grammar-lessons/{lesson_id}/progress` | JWT, tài khoản hoạt động | `lesson_id: int; body: ProgressRequest` | `{'lesson_id', 'status'}` | `404`; [backend/app/api/grammar_lessons.py:67](../backend/app/api/grammar_lessons.py#L67) |

### B.11. grammar_practice

**Bảng B.11. API module `grammar_practice`.** Nguồn: [backend/app/api/grammar_practice.py](../backend/app/api/grammar_practice.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `GET /grammar-practice/patterns`<br>`GET /api/grammar-practice/patterns` | JWT, tài khoản hoạt động | `jlpt_level: str = Query(...)` | `{'jlpt_level', 'patterns'}` | `Không ném trực tiếp`; [backend/app/api/grammar_practice.py:72](../backend/app/api/grammar_practice.py#L72) |
| `POST /grammar-practice/sessions`<br>`POST /api/grammar-practice/sessions` | JWT, tài khoản hoạt động | `body: SessionRequest` | `{'session_id', 'questions', 'selection_report', 'generation', 'fallback_to_bank', 'generated_set_id', 'message'}` | `404, 422`; [backend/app/api/grammar_practice.py:91](../backend/app/api/grammar_practice.py#L91) |
| `POST /grammar-practice/sessions/{session_id}/answer`<br>`POST /api/grammar-practice/sessions/{session_id}/answer` | JWT, tài khoản hoạt động | `session_id: int; body: AnswerRequest` | `_answer_data(...)` | `404, 409`; [backend/app/api/grammar_practice.py:160](../backend/app/api/grammar_practice.py#L160) |
| `POST /grammar-practice/sessions/{session_id}/finish`<br>`POST /api/grammar-practice/sessions/{session_id}/finish` | JWT, tài khoản hoạt động | `session_id: int` | `{'score', 'total', 'duration_seconds', 'by_rule', 'wrong_question_ids'}` | `Không ném trực tiếp`; [backend/app/api/grammar_practice.py:192](../backend/app/api/grammar_practice.py#L192) |
| `GET /grammar-practice/stats`<br>`GET /api/grammar-practice/stats` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `{'by_jlpt', 'by_pattern', 'weak_patterns', 'activity_7_days'}` | `Không ném trực tiếp`; [backend/app/api/grammar_practice.py:215](../backend/app/api/grammar_practice.py#L215) |
| `POST /grammar-practice/generate`<br>`POST /api/grammar-practice/generate` | JWT, tài khoản hoạt động | `body: GenerateRequest` | `Response động; xem handler/service` | `404, 422`; [backend/app/api/grammar_practice.py:248](../backend/app/api/grammar_practice.py#L248) |
| `POST /grammar-practice/from-library`<br>`POST /api/grammar-practice/from-library` | JWT, tài khoản hoạt động | `body: LibraryGenerateRequest` | `Response động; xem handler/service` | `422`; [backend/app/api/grammar_practice.py:262](../backend/app/api/grammar_practice.py#L262) |
| `GET /grammar-practice/sessions/{session_id}`<br>`GET /api/grammar-practice/sessions/{session_id}` | JWT, tài khoản hoạt động | `session_id: int` | `{'session_id', 'questions', 'answers', 'completed', 'selection_report', 'generation', 'fallback_to_bank'}` | `Không ném trực tiếp`; [backend/app/api/grammar_practice.py:287](../backend/app/api/grammar_practice.py#L287) |
| `GET /grammar-practice/sets`<br>`GET /api/grammar-practice/sets` | JWT, tài khoản hoạt động | `limit: int = Query(20, ge=1, le=50); offset: int = Query(0, ge=0)` | `{'items', 'total', 'limit', 'offset'}` | `Không ném trực tiếp`; [backend/app/api/grammar_practice.py:309](../backend/app/api/grammar_practice.py#L309) |
| `PUT /grammar-practice/sets/{set_id}`<br>`PUT /api/grammar-practice/sets/{set_id}` | JWT, tài khoản hoạt động | `set_id: int; body: RenameSet` | `{'id', 'title'}` | `422`; [backend/app/api/grammar_practice.py:326](../backend/app/api/grammar_practice.py#L326) |
| `DELETE /grammar-practice/sets/{set_id}`<br>`DELETE /api/grammar-practice/sets/{set_id}` | JWT, tài khoản hoạt động | `set_id: int` | `Không body; HTTP 204` | `Không ném trực tiếp`; [backend/app/api/grammar_practice.py:333](../backend/app/api/grammar_practice.py#L333) |

### B.12. internship

**Bảng B.12. API module `internship`.** Nguồn: [backend/app/api/internship.py](../backend/app/api/internship.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `GET /internship/profile`<br>`GET /api/internship/profile` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `{'user_id', 'username', 'current_industry', 'current_level', 'exp_points', 'next_level_exp', 'prev_level_exp', 'company_name', 'job_title', 'interview_passed', 'total_interviews', 'total_scenarios_completed', 'manner_score_avg', 'keigo_score_avg', 'recent_sessions'}; internship_service.get_or_create_internship_profile` | `Không ném trực tiếp`; [backend/app/api/internship.py:42](../backend/app/api/internship.py#L42) |
| `GET /internship/industries`<br>`GET /api/internship/industries` | Không khai báo xác thực | `Không tham số nghiệp vụ` | `internship_service.get_industries_catalog(...); internship_service.get_industries_catalog` | `Không ném trực tiếp`; [backend/app/api/internship.py:92](../backend/app/api/internship.py#L92) |
| `GET /internship/handbook`<br>`GET /api/internship/handbook` | Không khai báo xác thực | `Không tham số nghiệp vụ` | `internship_service.get_handbook_data(...); internship_service.get_handbook_data` | `Không ném trực tiếp`; [backend/app/api/internship.py:98](../backend/app/api/internship.py#L98) |
| `POST /internship/interview/start`<br>`POST /api/internship/interview/start` | JWT, tài khoản hoạt động | `payload: StartInterviewRequest` | `Response động; xem handler/service; internship_service.start_interview_session` | `Không ném trực tiếp`; [backend/app/api/internship.py:104](../backend/app/api/internship.py#L104) |
| `POST /internship/cv/parse-text`<br>`POST /api/internship/cv/parse-text` | Không khai báo xác thực | `payload: ParseCVTextRequest` | `{'raw_cv_text', 'parsed_cv'}` | `500`; [backend/app/api/internship.py:119](../backend/app/api/internship.py#L119) |
| `POST /internship/cv/upload`<br>`POST /api/internship/cv/upload` | Không khai báo xác thực | `file: UploadFile = File(...)` | `{'filename', 'raw_cv_text', 'parsed_cv'}` | `400, 500`; [backend/app/api/internship.py:132](../backend/app/api/internship.py#L132) |
| `POST /internship/interview/start-with-cv`<br>`POST /api/internship/interview/start-with-cv` | JWT, tài khoản hoạt động | `payload: StartInterviewWithCVRequest` | `Response động; xem handler/service; internship_service.start_interview_session_with_cv` | `500`; [backend/app/api/internship.py:159](../backend/app/api/internship.py#L159) |
| `POST /internship/workplace/start`<br>`POST /api/internship/workplace/start` | JWT, tài khoản hoạt động | `payload: StartWorkplaceRequest` | `Response động; xem handler/service; internship_service.start_workplace_session` | `Không ném trực tiếp`; [backend/app/api/internship.py:183](../backend/app/api/internship.py#L183) |
| `POST /internship/sessions/{session_id}/turn`<br>`POST /api/internship/sessions/{session_id}/turn` | JWT, tài khoản hoạt động | `session_id: uuid.UUID; payload: TurnAnswerRequest` | `Response động; xem handler/service; internship_service.process_turn_answer` | `400, 500, 503`; [backend/app/api/internship.py:198](../backend/app/api/internship.py#L198) |
| `GET /internship/sessions/{session_id}`<br>`GET /api/internship/sessions/{session_id}` | JWT, tài khoản hoạt động | `session_id: uuid.UUID` | `internship_service.format_session_response(...); internship_service.format_session_response` | `404`; [backend/app/api/internship.py:221](../backend/app/api/internship.py#L221) |
| `GET /internship/sessions`<br>`GET /api/internship/sessions` | JWT, tài khoản hoạt động | `limit: int = Query(default=20, ge=1, le=100); offset: int = Query(default=0, ge=0)` | `{'total', 'items'}` | `Không ném trực tiếp`; [backend/app/api/internship.py:238](../backend/app/api/internship.py#L238) |

### B.13. kanji

**Bảng B.13. API module `kanji`.** Nguồn: [backend/app/api/kanji.py](../backend/app/api/kanji.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `GET /kanji/list`<br>`GET /api/kanji/list` | Không khai báo xác thực | `jlpt: str = Query(default='all', pattern='^(N5&#124;N4&#124;N3&#124;N2&#124;N1&#124;all&#124;ALL&#124;n5&#124;n4&#124;n3&#124;n2&#124;n1)$'); limit: int = Query(default=50, ge=1, le=500); offset: int = Query(default=0, ge=0); search: Optional[str] = Query(default=None); search_mode: str = Query('all', pattern='^(all&#124;reading&#124;meaning)$'); stroke_count: Optional[int] = Query(None, ge=1, le=50); component: Optional[str] = Query(None, min_length=1, max_length=1)` | `{'items', 'total', 'limit', 'offset'}` | `Không ném trực tiếp`; [backend/app/api/kanji.py:41](../backend/app/api/kanji.py#L41) |
| `GET /kanji/lookup-filters`<br>`GET /api/kanji/lookup-filters` | Không khai báo xác thực | `Không tham số nghiệp vụ` | `filters(...)` | `Không ném trực tiếp`; [backend/app/api/kanji.py:62](../backend/app/api/kanji.py#L62) |
| `GET /kanji/quiz`<br>`GET /api/kanji/quiz` | Không khai báo xác thực | `mode: str = Query(default='meaning_match', pattern='^(meaning_match&#124;reading_match&#124;kanji_match&#124;matching_grid)$'); jlpt: str = Query(default='all', pattern='^(N5&#124;N4&#124;N3&#124;all&#124;ALL&#124;n5&#124;n4&#124;n3)$'); count: int = Query(default=10, ge=1, le=50)` | `{'items', 'selection_report'} / {'pairs', 'selection_report'}` | `Không ném trực tiếp`; [backend/app/api/kanji.py:68](../backend/app/api/kanji.py#L68) |
| `GET /kanji/matching-grid`<br>`GET /api/kanji/matching-grid` | Không khai báo xác thực | `jlpt: str = Query(default='all', pattern='^(N5&#124;N4&#124;N3&#124;all&#124;ALL&#124;n5&#124;n4&#124;n3)$'); count: int = Query(default=6, ge=2, le=12)` | `kanji_dictionary_service.matching_grid(...)` | `Không ném trực tiếp`; [backend/app/api/kanji.py:87](../backend/app/api/kanji.py#L87) |
| `GET /kanji/word-matching-grid`<br>`GET /api/kanji/word-matching-grid` | Không khai báo xác thực | `jlpt: str = Query(default='all', pattern='^(N5&#124;N4&#124;N3&#124;all&#124;ALL&#124;n5&#124;n4&#124;n3)$'); count: int = Query(default=6, ge=2, le=12)` | `kanji_dictionary_service.word_matching_grid(...)` | `Không ném trực tiếp`; [backend/app/api/kanji.py:96](../backend/app/api/kanji.py#L96) |
| `GET /kanji/dictionary-status`<br>`GET /api/kanji/dictionary-status` | Không khai báo xác thực | `Không tham số nghiệp vụ` | `kanji_dictionary_service.validate(...)` | `Không ném trực tiếp`; [backend/app/api/kanji.py:105](../backend/app/api/kanji.py#L105) |
| `GET /api/kanji/{kanji}/handwriting-samples`<br>`GET /api/api/kanji/{kanji}/handwriting-samples`<br>`GET /kanji/{kanji}/handwriting-samples` | Không khai báo xác thực | `kanji: str; limit: int = Query(default=5, ge=1, le=12)` | `kanji_dictionary_service.handwriting_samples(...)` | `Không ném trực tiếp`; [backend/app/api/kanji.py:112](../backend/app/api/kanji.py#L112) |
| `GET /kanji`<br>`GET /api/kanji` | Không khai báo xác thực | `search: Optional[str] = Query(default=None, description='Search character, meaning, reading, or romaji'); jlpt_level: Optional[schemas.JlptLevel] = None; limit: int = Query(default=50, ge=1, le=200); offset: int = Query(default=0, ge=0)` | `schemas.KanjiListResponse` | `Không ném trực tiếp`; [backend/app/api/kanji.py:121](../backend/app/api/kanji.py#L121) |
| `POST /api/kanji/recognize`<br>`POST /api/api/kanji/recognize`<br>`POST /kanji/recognize` | Không khai báo xác thực | `payload: schemas.KanjiRecognitionRequest` | `schemas.KanjiRecognitionResponse` | `400_BAD_REQUEST`; [backend/app/api/kanji.py:141](../backend/app/api/kanji.py#L141) |
| `POST /api/kanji/correction`<br>`POST /api/api/kanji/correction`<br>`POST /kanji/correction` | Không khai báo xác thực | `payload: schemas.KanjiCorrectionRequest` | `{'success', 'sample_id'}` | `Không ném trực tiếp`; [backend/app/api/kanji.py:150](../backend/app/api/kanji.py#L150) |
| `GET /api/kanji/model-info`<br>`GET /api/api/kanji/model-info`<br>`GET /kanji/model-info` | Không khai báo xác thực | `Không tham số nghiệp vụ` | `schemas.KanjiModelInfoResponse` | `Không ném trực tiếp`; [backend/app/api/kanji.py:165](../backend/app/api/kanji.py#L165) |
| `GET /api/kanji/supported`<br>`GET /api/api/kanji/supported`<br>`GET /kanji/supported` | Không khai báo xác thực | `Không tham số nghiệp vụ` | `schemas.SupportedKanjiVGResponse` | `Không ném trực tiếp`; [backend/app/api/kanji.py:172](../backend/app/api/kanji.py#L172) |
| `GET /api/kanji/{kanji}/strokes`<br>`GET /api/api/kanji/{kanji}/strokes`<br>`GET /kanji/{kanji}/strokes` | Không khai báo xác thực | `kanji: str` | `schemas.KanjiVGStrokeData` | `Không ném trực tiếp`; [backend/app/api/kanji.py:179](../backend/app/api/kanji.py#L179) |
| `GET /api/kanji/{kanji}/metadata`<br>`GET /api/api/kanji/{kanji}/metadata`<br>`GET /kanji/{kanji}/metadata` | Không khai báo xác thực | `kanji: str` | `schemas.KanjiVGMetadata` | `Không ném trực tiếp`; [backend/app/api/kanji.py:186](../backend/app/api/kanji.py#L186) |
| `GET /kanji/{kanji}/stroke-order`<br>`GET /api/kanji/{kanji}/stroke-order` | Không khai báo xác thực | `kanji: str` | `kanjivg_service.get_stroke_order_response(...)` | `Không ném trực tiếp`; [backend/app/api/kanji.py:192](../backend/app/api/kanji.py#L192) |
| `GET /kanji/{kanji_key}`<br>`GET /api/kanji/{kanji_key}` | Không khai báo xác thực | `kanji_key: str` | `learning_content_service.get_kanji(...)` | `404_NOT_FOUND`; [backend/app/api/kanji.py:198](../backend/app/api/kanji.py#L198) |
| `POST /kanji`<br>`POST /api/kanji` | Không khai báo xác thực | `payload: schemas.KanjiCreate` | `schemas.Kanji; HTTP 201_CREATED` | `Không ném trực tiếp`; [backend/app/api/kanji.py:210](../backend/app/api/kanji.py#L210) |
| `GET /vocabulary`<br>`GET /api/vocabulary` | Không khai báo xác thực | `search: Optional[str] = Query(default=None, description='Search word, reading, or Vietnamese meaning'); jlpt_level: Optional[schemas.JlptLevel] = None; limit: int = Query(default=50, ge=1, le=200); offset: int = Query(default=0, ge=0)` | `schemas.VocabularyListResponse` | `Không ném trực tiếp`; [backend/app/api/kanji.py:216](../backend/app/api/kanji.py#L216) |
| `POST /vocabulary`<br>`POST /api/vocabulary` | Không khai báo xác thực | `payload: schemas.VocabularyCreate` | `schemas.Vocabulary; HTTP 201_CREATED` | `Không ném trực tiếp`; [backend/app/api/kanji.py:240](../backend/app/api/kanji.py#L240) |

### B.14. kanji_notes

**Bảng B.14. API module `kanji_notes`.** Nguồn: [backend/app/api/kanji_notes.py](../backend/app/api/kanji_notes.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `GET /kanji-notes/{kanji}`<br>`GET /api/kanji-notes/{kanji}` | JWT, tài khoản hoạt động | `kanji: str` | `result(...)` | `Không ném trực tiếp`; [backend/app/api/kanji_notes.py:35](../backend/app/api/kanji_notes.py#L35) |
| `PUT /kanji-notes/{kanji}`<br>`PUT /api/kanji-notes/{kanji}` | JWT, tài khoản hoạt động | `kanji: str; body: NoteRequest` | `result(...)` | `Không ném trực tiếp`; [backend/app/api/kanji_notes.py:39](../backend/app/api/kanji_notes.py#L39) |

### B.15. kanji_study

**Bảng B.15. API module `kanji_study`.** Nguồn: [backend/app/api/kanji_study.py](../backend/app/api/kanji_study.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `GET /kanji-study/progress`<br>`GET /api/kanji-study/progress` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `{'items', 'total'}` | `Không ném trực tiếp`; [backend/app/api/kanji_study.py:19](../backend/app/api/kanji_study.py#L19) |
| `PUT /kanji-study/progress/{character}`<br>`PUT /api/kanji-study/progress/{character}` | JWT, tài khoản hoạt động | `character: str; body: ReviewRequest` | `public(...)` | `404`; [backend/app/api/kanji_study.py:29](../backend/app/api/kanji_study.py#L29) |

### B.16. kanji_writing

**Bảng B.16. API module `kanji_writing`.** Nguồn: [backend/app/api/kanji_writing.py](../backend/app/api/kanji_writing.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `POST /kanji-writing/reports`<br>`POST /api/kanji-writing/reports` | JWT, tài khoản hoạt động | `body: WritingReportRequest` | `{'id', 'saved'}` | `404, 409, 422`; [backend/app/api/kanji_writing.py:55](../backend/app/api/kanji_writing.py#L55) |
| `GET /kanji-writing/reports`<br>`GET /api/kanji-writing/reports` | JWT, tài khoản hoạt động | `offset: int = Query(default=0, ge=0, le=100000); limit: int = Query(default=20, ge=1, le=100)` | `{'items', 'offset', 'limit', 'has_more'}` | `Không ném trực tiếp`; [backend/app/api/kanji_writing.py:79](../backend/app/api/kanji_writing.py#L79) |
| `GET /kanji-writing/supported`<br>`GET /api/kanji-writing/supported` | Không khai báo xác thực | `level: Literal['N5', 'N4', 'N3'] &#124; None = None` | `{'items', 'total'}` | `Không ném trực tiếp`; [backend/app/api/kanji_writing.py:87](../backend/app/api/kanji_writing.py#L87) |
| `GET /kanji-writing/rules`<br>`GET /api/kanji-writing/rules` | Không khai báo xác thực | `Không tham số nghiệp vụ` | `{'version', 'weights', 'pass_score', 'profiles', 'shape_distance_tolerance', 'shape_distance_multiplier'}` | `Không ném trực tiếp`; [backend/app/api/kanji_writing.py:93](../backend/app/api/kanji_writing.py#L93) |
| `GET /kanji-writing/progress`<br>`GET /api/kanji-writing/progress` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `{'items', 'mastery_rule'}` | `Không ném trực tiếp`; [backend/app/api/kanji_writing.py:102](../backend/app/api/kanji_writing.py#L102) |
| `GET /kanji-writing/template/{kanji}`<br>`GET /api/kanji-writing/template/{kanji}` | Không khai báo xác thực | `kanji: str` | `template_response(...)` | `404`; [backend/app/api/kanji_writing.py:122](../backend/app/api/kanji_writing.py#L122) |
| `POST /kanji-writing/evaluate`<br>`POST /api/kanji-writing/evaluate` | JWT, tài khoản hoạt động | `body: WritingRequest` | `{'saved', 'attempt_id'}` | `404, 409, 422`; [backend/app/api/kanji_writing.py:129](../backend/app/api/kanji_writing.py#L129) |

### B.17. learning

**Bảng B.17. API module `learning`.** Nguồn: [backend/app/api/learning.py](../backend/app/api/learning.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `GET /learning/overview`<br>`GET /api/learning/overview` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `service.overview(...); service.overview` | `Không ném trực tiếp`; [backend/app/api/learning.py:25](../backend/app/api/learning.py#L25) |
| `GET /learning/roadmap`<br>`GET /api/learning/roadmap` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `service.roadmap(...); service.roadmap` | `Không ném trực tiếp`; [backend/app/api/learning.py:30](../backend/app/api/learning.py#L30) |
| `GET /learning/mastery`<br>`GET /api/learning/mastery` | JWT, tài khoản hoạt động | `skill: Skill &#124; None = None; level: Level &#124; None = None; offset: int = Query(0, ge=0, le=100000); limit: int = Query(20, ge=1, le=100)` | `{'items', 'total', 'offset', 'limit', 'has_more', 'skills', 'coverage'}; service.mastery_items, service.skills` | `Không ném trực tiếp`; [backend/app/api/learning.py:35](../backend/app/api/learning.py#L35) |
| `GET /learning/reports`<br>`GET /api/learning/reports` | JWT, tài khoản hoạt động | `period: Literal['week', 'month'] = 'week'; anchor: date &#124; None = None; offset: int = Query(0, ge=0, le=51); limit: int = Query(1, ge=1, le=12)` | `{'items', 'offset', 'limit', 'total', 'has_more', 'coverage'}; service.period_bounds, service.previous_start, service.report` | `422`; [backend/app/api/learning.py:43](../backend/app/api/learning.py#L43) |
| `GET /learning/goals`<br>`GET /api/learning/goals` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `service.weekly_goals(...); service.weekly_goals` | `Không ném trực tiếp`; [backend/app/api/learning.py:64](../backend/app/api/learning.py#L64) |
| `PUT /learning/goals`<br>`PUT /api/learning/goals` | JWT, tài khoản hoạt động | `body: GoalRequest` | `{'study_days', 'lessons'}` | `Không ném trực tiếp`; [backend/app/api/learning.py:69](../backend/app/api/learning.py#L69) |

### B.18. library

**Bảng B.18. API module `library`.** Nguồn: [backend/app/api/library.py](../backend/app/api/library.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `POST /library/grammar-suggestions`<br>`POST /api/library/grammar-suggestions` | JWT, tài khoản hoạt động | `request: GrammarDocumentSuggestionsRequest; language: Optional[Literal['vi', 'en']] = None` | `DocumentListResponse` | `Không ném trực tiếp`; [backend/app/api/library.py:35](../backend/app/api/library.py#L35) |
| `GET /library/quiz` | Không khai báo xác thực | `mode: str = Query(default='vocabulary_matching_grid', pattern='^vocabulary_matching_grid$'); jlpt: str = Query(default='all', pattern='^(N5&#124;N4&#124;N3&#124;N2&#124;N1&#124;all&#124;ALL&#124;n5&#124;n4&#124;n3&#124;n2&#124;n1)$'); count: int = Query(default=6, ge=2, le=12)` | `{'pairs'}; library_service.vocabulary_matching_pairs` | `Không ném trực tiếp`; [backend/app/api/library.py:52](../backend/app/api/library.py#L52) |
| `POST /library/fetch-url`<br>`POST /api/library/fetch-url` | JWT, tài khoản hoạt động | `payload: DocumentFetchUrlRequest` | `DocumentFetchUrlResponse` | `Không ném trực tiếp`; [backend/app/api/library.py:65](../backend/app/api/library.py#L65) |
| `POST /library/parse-file`<br>`POST /api/library/parse-file` | JWT, tài khoản hoạt động | `file: UploadFile = File(...)` | `DocumentParseFileResponse` | `Không ném trực tiếp`; [backend/app/api/library.py:76](../backend/app/api/library.py#L76) |
| `POST /library/upload`<br>`POST /api/library/upload` | JWT, tài khoản hoạt động | `file: UploadFile = File(...); title: Optional[str] = Form(None); document_type: str = Form('vocabulary'); jlpt_level: Optional[str] = Form(None); tags: Optional[str] = Form('')` | `DocumentSchema; HTTP 201_CREATED` | `Không ném trực tiếp`; [backend/app/api/library.py:91](../backend/app/api/library.py#L91) |
| `GET /library/documents`<br>`GET /api/library/documents` | JWT, tài khoản hoạt động | `document_type: Optional[str] = None; jlpt_level: Optional[str] = None; tag: Optional[str] = None; sort: Literal['newest', 'oldest', 'alphabetical', 'alphabetical_desc', 'relevance'] = 'newest'; scope: Literal['all', 'mine', 'system'] = 'all'; limit: int = Query(24, ge=1, le=100); offset: int = Query(0, ge=0); language: Optional[Literal['vi', 'en']] = None` | `DocumentListResponse` | `Không ném trực tiếp`; [backend/app/api/library.py:122](../backend/app/api/library.py#L122) |
| `GET /library/documents/{document_id}`<br>`GET /api/library/documents/{document_id}` | JWT, tài khoản hoạt động | `document_id: int; language: Optional[Literal['vi', 'en']] = None` | `DocumentSchema` | `Không ném trực tiếp`; [backend/app/api/library.py:151](../backend/app/api/library.py#L151) |
| `POST /library/documents`<br>`POST /api/library/documents` | JWT, tài khoản hoạt động | `payload: DocumentCreate` | `DocumentSchema; HTTP 201_CREATED` | `Không ném trực tiếp`; [backend/app/api/library.py:164](../backend/app/api/library.py#L164) |
| `PUT /library/documents/{document_id}`<br>`PUT /api/library/documents/{document_id}` | JWT, tài khoản hoạt động | `document_id: int; payload: DocumentUpdate` | `DocumentSchema` | `Không ném trực tiếp`; [backend/app/api/library.py:175](../backend/app/api/library.py#L175) |
| `DELETE /library/documents/{document_id}`<br>`DELETE /api/library/documents/{document_id}` | JWT, tài khoản hoạt động | `document_id: int` | `Không body; library_service.delete_document; HTTP 204_NO_CONTENT` | `Không ném trực tiếp`; [backend/app/api/library.py:187](../backend/app/api/library.py#L187) |
| `POST /library/search`<br>`POST /api/library/search` | JWT, tài khoản hoạt động | `request: DocumentSearchRequest; language: Optional[Literal['vi', 'en']] = None` | `LibrarySearchResponse` | `Không ném trực tiếp`; [backend/app/api/library.py:199](../backend/app/api/library.py#L199) |
| `GET /library/categories`<br>`GET /api/library/categories` | JWT, tài khoản hoạt động | `scope: Literal['all', 'mine', 'system'] = 'all'` | `LibraryCategoriesResponse` | `Không ném trực tiếp`; [backend/app/api/library.py:221](../backend/app/api/library.py#L221) |
| `GET /library/stats`<br>`GET /api/library/stats` | JWT, tài khoản hoạt động | `scope: Literal['all', 'mine', 'system'] = 'all'` | `LibraryStatsResponse` | `Không ném trực tiếp`; [backend/app/api/library.py:232](../backend/app/api/library.py#L232) |

### B.19. listening

**Bảng B.19. API module `listening`.** Nguồn: [backend/app/api/listening.py](../backend/app/api/listening.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `GET /listening/lessons/{lesson_id}/exercises`<br>`GET /api/listening/lessons/{lesson_id}/exercises` | JWT, tài khoản hoạt động | `lesson_id: int` | `{'lesson_id', 'revision', 'questions'}` | `Không ném trực tiếp`; [backend/app/api/listening.py:45](../backend/app/api/listening.py#L45) |
| `POST /listening/lessons/{lesson_id}/attempts`<br>`POST /api/listening/lessons/{lesson_id}/attempts` | JWT, tài khoản hoạt động | `lesson_id: int; body: ListeningAttemptRequest` | `{'id', 'mode', 'created_at'}; HTTP 201` | `409, 422`; [backend/app/api/listening.py:52](../backend/app/api/listening.py#L52) |
| `GET /listening/lessons/{lesson_id}/attempts`<br>`GET /api/listening/lessons/{lesson_id}/attempts` | JWT, tài khoản hoạt động | `lesson_id: int; limit: int = Query(10, ge=1, le=50)` | `{'items'}` | `Không ném trực tiếp`; [backend/app/api/listening.py:70](../backend/app/api/listening.py#L70) |
| `POST /listening/video/parse`<br>`POST /api/listening/video/parse` | JWT, tài khoản hoạt động | `body: SubtitleParseRequest` | `{'video', 'segments'}` | `422`; [backend/app/api/listening.py:106](../backend/app/api/listening.py#L106) |
| `POST /listening/video/lessons`<br>`POST /api/listening/video/lessons` | JWT, tài khoản hoạt động | `body: VideoSaveRequest` | `{'id'}; HTTP 201` | `422`; [backend/app/api/listening.py:115](../backend/app/api/listening.py#L115) |
| `GET /listening/lessons`<br>`GET /api/listening/lessons` | Tùy chọn đăng nhập | `jlpt_level: Optional[str] = None; topic: Optional[str] = None; search: Optional[str] = None; limit: int = Query(20, ge=1, le=100); offset: int = Query(0, ge=0); source: Optional[str] = None` | `{'items', 'total', 'limit', 'offset', 'facets'}` | `Không ném trực tiếp`; [backend/app/api/listening.py:187](../backend/app/api/listening.py#L187) |
| `GET /listening/lessons/{lesson_id}`<br>`GET /api/listening/lessons/{lesson_id}` | Tùy chọn đăng nhập | `lesson_id: int` | `{'id', 'title', 'jlpt_level', 'topic', 'description', 'segments', 'duration_ms', 'source', 'video_url', 'video_provider', 'video_id', 'source_note', 'subtitles_unreviewed'}` | `404`; [backend/app/api/listening.py:226](../backend/app/api/listening.py#L226) |
| `GET /listening/lessons/{lesson_id}/audio`<br>`GET /api/listening/lessons/{lesson_id}/audio` | JWT, tài khoản hoạt động | `lesson_id: int; range_header: Optional[str] = Header(None, alias='Range')` | `StreamingResponse(...)` | `404, 416, 503`; [backend/app/api/listening.py:257](../backend/app/api/listening.py#L257) |
| `POST /listening/lessons/from-library`<br>`POST /api/listening/lessons/from-library` | JWT, tài khoản hoạt động | `body: LibraryDraftRequest` | `{'document_id', 'jlpt_level', 'topic'}; library_service.get_document` | `404, 502`; [backend/app/api/listening.py:323](../backend/app/api/listening.py#L323) |
| `POST /listening/lessons/from-library/save`<br>`POST /api/listening/lessons/from-library/save` | JWT, tài khoản hoạt động | `body: LibraryLessonSaveRequest` | `{'id', 'title', 'jlpt_level', 'topic', 'description', 'segments', 'duration_ms', 'source'}; library_service.get_document; HTTP 201` | `404, 422`; [backend/app/api/listening.py:343](../backend/app/api/listening.py#L343) |

### B.20. minigame_learning

**Bảng B.20. API module `minigame_learning`.** Nguồn: [backend/app/api/minigame_learning.py](../backend/app/api/minigame_learning.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `POST /minigames/learning-events`<br>`POST /api/minigames/learning-events` | JWT, tài khoản hoạt động | `body: SyncRequest` | `{'acknowledged'}` | `409, 422`; [backend/app/api/minigame_learning.py:23](../backend/app/api/minigame_learning.py#L23) |
| `GET /minigames/review`<br>`GET /api/minigames/review` | JWT, tài khoản hoạt động | `limit: int = Query(30, ge=1, le=100); offset: int = Query(0, ge=0, le=100000)` | `review_items(...)` | `Không ném trực tiếp`; [backend/app/api/minigame_learning.py:43](../backend/app/api/minigame_learning.py#L43) |

### B.21. minigame_rewards

**Bảng B.21. API module `minigame_rewards`.** Nguồn: [backend/app/api/minigame_rewards.py](../backend/app/api/minigame_rewards.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `GET /minigames/rewards`<br>`GET /api/minigames/rewards` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `rewards.overview(...)` | `Không ném trực tiếp`; [backend/app/api/minigame_rewards.py:32](../backend/app/api/minigame_rewards.py#L32) |
| `POST /minigames/rewards/rounds`<br>`POST /api/minigames/rewards/rounds` | JWT, tài khoản hoạt động | `body: StartRound` | `Response động; xem handler/service` | `Không ném trực tiếp`; [backend/app/api/minigame_rewards.py:37](../backend/app/api/minigame_rewards.py#L37) |
| `POST /minigames/rewards/rounds/{receipt}/finish`<br>`POST /api/minigames/rewards/rounds/{receipt}/finish` | JWT, tài khoản hoạt động | `receipt: str; body: FinishRound` | `Response động; xem handler/service` | `Không ném trực tiếp`; [backend/app/api/minigame_rewards.py:48](../backend/app/api/minigame_rewards.py#L48) |

### B.22. notifications

**Bảng B.22. API module `notifications`.** Nguồn: [backend/app/api/notifications.py](../backend/app/api/notifications.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `GET /notifications`<br>`GET /api/notifications`<br>`GET /notifications/`<br>`GET /api/notifications/` | JWT, tài khoản hoạt động | `limit: int = Query(default=20, ge=1, le=100); unread_only: bool = False` | `Response động; xem handler/service` | `Không ném trực tiếp`; [backend/app/api/notifications.py:22](../backend/app/api/notifications.py#L22) |
| `GET /notifications/unread-count`<br>`GET /api/notifications/unread-count` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `{'unread_count'}` | `Không ném trực tiếp`; [backend/app/api/notifications.py:32](../backend/app/api/notifications.py#L32) |
| `POST /notifications/{notification_id}/read`<br>`POST /api/notifications/{notification_id}/read` | JWT, tài khoản hoạt động | `notification_id: int` | `_serialize(...)` | `404`; [backend/app/api/notifications.py:39](../backend/app/api/notifications.py#L39) |
| `POST /notifications/read-all`<br>`POST /api/notifications/read-all` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `{'updated'}` | `Không ném trực tiếp`; [backend/app/api/notifications.py:53](../backend/app/api/notifications.py#L53) |
| `DELETE /notifications/{notification_id}`<br>`DELETE /api/notifications/{notification_id}` | JWT, tài khoản hoạt động | `notification_id: int` | `Không body; HTTP 204` | `404`; [backend/app/api/notifications.py:62](../backend/app/api/notifications.py#L62) |

### B.23. placement

**Bảng B.23. API module `placement`.** Nguồn: [backend/app/api/placement.py](../backend/app/api/placement.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `GET /placement/status`<br>`GET /api/placement/status` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `StatusResponse` | `Không ném trực tiếp`; [backend/app/api/placement.py:151](../backend/app/api/placement.py#L151) |
| `GET /placement/levels`<br>`GET /api/placement/levels` | JWT, tài khoản hoạt động | `language: Literal['vi', 'en'] = 'vi'` | `{'levels', 'min_questions', 'max_questions', 'time_limit_seconds'}` | `Không ném trực tiếp`; [backend/app/api/placement.py:167](../backend/app/api/placement.py#L167) |
| `GET /placement/profile/summary`<br>`GET /api/placement/profile/summary` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `profile_summary(...)` | `Không ném trực tiếp`; [backend/app/api/placement.py:172](../backend/app/api/placement.py#L172) |
| `GET /placement/attempts`<br>`GET /api/placement/attempts` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `list[AttemptResponse]` | `Không ném trực tiếp`; [backend/app/api/placement.py:177](../backend/app/api/placement.py#L177) |
| `POST /placement/attempts`<br>`POST /api/placement/attempts` | JWT, tài khoản hoạt động | `body: StartRequest` | `AttemptResponse` | `Không ném trực tiếp`; [backend/app/api/placement.py:183](../backend/app/api/placement.py#L183) |
| `GET /placement/attempts/{attempt_id}`<br>`GET /api/placement/attempts/{attempt_id}` | JWT, tài khoản hoạt động | `attempt_id: int` | `AttemptResponse` | `Không ném trực tiếp`; [backend/app/api/placement.py:190](../backend/app/api/placement.py#L190) |
| `POST /placement/attempts/{attempt_id}/answers`<br>`POST /api/placement/attempts/{attempt_id}/answers` | JWT, tài khoản hoạt động | `attempt_id: int; body: AnswerRequest` | `AttemptResponse` | `Không ném trực tiếp`; [backend/app/api/placement.py:198](../backend/app/api/placement.py#L198) |
| `POST /placement/attempts/{attempt_id}/submit`<br>`POST /api/placement/attempts/{attempt_id}/submit` | JWT, tài khoản hoạt động | `attempt_id: int` | `AttemptResponse` | `409`; [backend/app/api/placement.py:209](../backend/app/api/placement.py#L209) |
| `GET /placement/attempts/{attempt_id}/result`<br>`GET /api/placement/attempts/{attempt_id}/result` | JWT, tài khoản hoạt động | `attempt_id: int` | `PlacementResult` | `409`; [backend/app/api/placement.py:220](../backend/app/api/placement.py#L220) |
| `POST /placement/attempts/{attempt_id}/abandon`<br>`POST /api/placement/attempts/{attempt_id}/abandon` | JWT, tài khoản hoạt động | `attempt_id: int` | `AttemptResponse` | `Không ném trực tiếp`; [backend/app/api/placement.py:230](../backend/app/api/placement.py#L230) |
| `GET /placement/attempts/{attempt_id}/media/{item_id}`<br>`GET /api/placement/attempts/{attempt_id}/media/{item_id}` | JWT, tài khoản hoạt động | `attempt_id: int; item_id: int` | `FileResponse(...)` | `404`; [backend/app/api/placement.py:240](../backend/app/api/placement.py#L240) |
| `POST /placement/attempts/{attempt_id}/confirm`<br>`POST /api/placement/attempts/{attempt_id}/confirm` | JWT, tài khoản hoạt động | `attempt_id: int` | `AttemptResponse` | `409`; [backend/app/api/placement.py:252](../backend/app/api/placement.py#L252) |

### B.24. push

**Bảng B.24. API module `push`.** Nguồn: [backend/app/api/push.py](../backend/app/api/push.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `GET /push/vapid-public-key`<br>`GET /api/push/vapid-public-key` | Không khai báo xác thực | `Không tham số nghiệp vụ` | `{'enabled', 'public_key'}` | `Không ném trực tiếp`; [backend/app/api/push.py:31](../backend/app/api/push.py#L31) |
| `POST /push/subscribe`<br>`POST /api/push/subscribe` | JWT, tài khoản hoạt động | `payload: SubscribeRequest; request: Request` | `{'subscribed'}` | `409, 422, 503`; [backend/app/api/push.py:37](../backend/app/api/push.py#L37) |
| `DELETE /push/subscribe`<br>`DELETE /api/push/subscribe` | JWT, tài khoản hoạt động | `payload: UnsubscribeRequest` | `{'unsubscribed'}` | `Không ném trực tiếp`; [backend/app/api/push.py:64](../backend/app/api/push.py#L64) |
| `POST /push/test`<br>`POST /api/push/test` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `{'message'}` | `503`; [backend/app/api/push.py:73](../backend/app/api/push.py#L73) |

### B.25. reminders

**Bảng B.25. API module `reminders`.** Nguồn: [backend/app/api/reminders.py](../backend/app/api/reminders.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `GET /reminders/settings`<br>`GET /api/reminders/settings` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `_as_response(...)` | `Không ném trực tiếp`; [backend/app/api/reminders.py:76](../backend/app/api/reminders.py#L76) |
| `PUT /reminders/settings`<br>`PUT /api/reminders/settings` | JWT, tài khoản hoạt động | `payload: ReminderSettingsUpdate` | `_as_response(...)` | `422`; [backend/app/api/reminders.py:84](../backend/app/api/reminders.py#L84) |
| `GET /reminders/suggested-time`<br>`GET /api/reminders/suggested-time` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `{'suggested_time', 'sample_count', 'hour_count', 'timezone'}` | `Không ném trực tiếp`; [backend/app/api/reminders.py:102](../backend/app/api/reminders.py#L102) |

### B.26. rewards

**Bảng B.26. API module `rewards`.** Nguồn: [backend/app/api/rewards.py](../backend/app/api/rewards.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `GET /rewards/me`<br>`GET /api/rewards/me` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `{'points_balance', 'current_streak', 'longest_streak', 'last_completed_date', 'active_theme_id', 'active_background_id', 'unlocked'}` | `Không ném trực tiếp`; [backend/app/api/rewards.py:48](../backend/app/api/rewards.py#L48) |
| `GET /rewards/transactions`<br>`GET /api/rewards/transactions` | JWT, tài khoản hoạt động | `limit: int = Query(default=50, ge=1, le=200)` | `Response động; xem handler/service` | `Không ném trực tiếp`; [backend/app/api/rewards.py:62](../backend/app/api/rewards.py#L62) |
| `GET /rewards/shop`<br>`GET /api/rewards/shop` | JWT, tài khoản hoạt động | `Không tham số nghiệp vụ` | `Response động; xem handler/service` | `Không ném trực tiếp`; [backend/app/api/rewards.py:72](../backend/app/api/rewards.py#L72) |
| `POST /rewards/shop/purchase`<br>`POST /api/rewards/shop/purchase` | JWT, tài khoản hoạt động | `payload: PurchaseRequest` | `{'points_balance', 'purchased'}` | `Không ném trực tiếp`; [backend/app/api/rewards.py:87](../backend/app/api/rewards.py#L87) |
| `PUT /rewards/equip`<br>`PUT /api/rewards/equip` | JWT, tài khoản hoạt động | `payload: EquipRequest` | `{'active_theme_id', 'active_background_id'}` | `Không ném trực tiếp`; [backend/app/api/rewards.py:106](../backend/app/api/rewards.py#L106) |
| `POST /rewards/dev/grant`<br>`POST /api/rewards/dev/grant` | JWT, tài khoản hoạt động | `payload: GrantRequest` | `{'points_balance', 'transaction_id'}` | `404`; [backend/app/api/rewards.py:125](../backend/app/api/rewards.py#L125) |

### B.27. voice

**Bảng B.27. API module `voice`.** Nguồn: [backend/app/api/voice.py](../backend/app/api/voice.py). DTO là body JSON; File/Form là multipart; vô hướng khác xem path/query/header khai báo. Dependency user/DB đã chuyển sang cột quyền. Kiểm tra sở hữu có thể nằm trong service.

| Method và endpoint / alias | Quyền | Request (tên: kiểu và mặc định/giới hạn) | Response quan sát được | Lỗi trực tiếp / nguồn |
|---|---|---|---|---|
| `GET /voice/scenarios [CHƯA MOUNT]` | Không khai báo xác thực | `Không tham số nghiệp vụ` | `Response động; xem handler/service` | `Không ném trực tiếp`; [backend/app/api/voice.py:84](../backend/app/api/voice.py#L84) |
| `POST /voice/conversations [CHƯA MOUNT]` | JWT, tài khoản hoạt động | `payload: ConversationCreate` | `{'id', 'scenario_id', 'jlpt_level', 'status', 'opening_text', 'audio_url'}` | `404`; [backend/app/api/voice.py:89](../backend/app/api/voice.py#L89) |
| `POST /voice/transcribe [CHƯA MOUNT]` | JWT, tài khoản hoạt động | `audio: UploadFile = File(...)` | `{'text', 'confidence'}` | `400, 413, 415, 429, 503`; [backend/app/api/voice.py:119](../backend/app/api/voice.py#L119) |
| `POST /voice/conversations/{conversation_id}/turn [CHƯA MOUNT]` | JWT, tài khoản hoạt động | `conversation_id: uuid.UUID; payload: TurnRequest` | `{'chat_id', 'reply', 'audio_url'}; japanese_service.voice_completion` | `502`; [backend/app/api/voice.py:152](../backend/app/api/voice.py#L152) |
| `POST /voice/turns/{chat_id}/feedback [CHƯA MOUNT]` | JWT, tài khoản hoạt động | `chat_id: int` | `Response động; xem handler/service; japanese_service.voice_completion` | `404, 502`; [backend/app/api/voice.py:195](../backend/app/api/voice.py#L195) |
| `POST /voice/conversations/{conversation_id}/end [CHƯA MOUNT]` | JWT, tài khoản hoạt động | `conversation_id: uuid.UUID` | `{'summary', 'turn_count'}; japanese_service.voice_completion` | `404`; [backend/app/api/voice.py:227](../backend/app/api/voice.py#L227) |

**Bảng B.28. Endpoint metadata/health.** Nguồn: [backend/app/main.py](../backend/app/main.py). Health hiện không kiểm tra sâu DB/AI/index.

| Method | Endpoint | Quyền | Request | Response |
|---|---|---|---|---|
| GET | `/` | Công khai | Không | message, version, docs, redoc, features |
| GET | `/health` | Công khai | Không | status, message |

## Phụ lục C. DTO request/response và dữ liệu nội bộ

Trích lớp Pydantic có trường trong models/API/service. Kế thừa nhận thêm trường lớp cha. Các alias Level/Skill/QuestionType và validator cần xem file nguồn. Một số DTO chỉ dùng nội bộ hoặc thuộc module chưa mount; không suy endpoint từ tên DTO. Field ghi default/giới hạn khai báo, không phải dữ liệu người dùng.

### C.1. schemas.UserBase

**Bảng C.1. DTO `UserBase`.** Nguồn: [backend/app/models/schemas.py:9](../backend/app/models/schemas.py#L9). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `email` | `EmailStr` | `(bắt buộc)` |
| `username` | `str` | `(bắt buộc)` |

### C.2. schemas.UserCreate

**Bảng C.2. DTO `UserCreate`.** Nguồn: [backend/app/models/schemas.py:14](../backend/app/models/schemas.py#L14). Kế thừa: `UserBase`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `username` | `str` | `Field(min_length=3, max_length=20, pattern='^[a-zA-Z0-9_]+$')` |
| `password` | `str` | `Field(min_length=6)` |

### C.3. schemas.UserLogin

**Bảng C.3. DTO `UserLogin`.** Nguồn: [backend/app/models/schemas.py:19](../backend/app/models/schemas.py#L19). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `email` | `EmailStr` | `(bắt buộc)` |
| `password` | `str` | `(bắt buộc)` |

### C.4. schemas.User

**Bảng C.4. DTO `User`.** Nguồn: [backend/app/models/schemas.py:24](../backend/app/models/schemas.py#L24). Kế thừa: `UserBase`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `id` | `int` | `(bắt buộc)` |
| `is_active` | `bool` | `(bắt buộc)` |
| `current_jlpt_level` | `Optional[str]` | `'N5'` |
| `learning_goals` | `Optional[List[str]]` | `Field(default_factory=list)` |
| `exercise_points` | `Optional[int]` | `0` |
| `created_at` | `datetime` | `(bắt buộc)` |
| `updated_at` | `Optional[datetime]` | `None` |
| `ui_language` | `Optional[Literal['vi', 'en']]` | `None` |

### C.5. schemas.UserUpdate

**Bảng C.5. DTO `UserUpdate`.** Nguồn: [backend/app/models/schemas.py:47](../backend/app/models/schemas.py#L47). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `username` | `Optional[str]` | `None` |
| `current_jlpt_level` | `Optional[str]` | `Field(default=None, description='Compatibility field: accepts only the existing value. Change the level by completing and confirming a placement assessment.')` |
| `learning_goals` | `Optional[List[str]]` | `None` |
| `ui_language` | `Optional[Literal['vi', 'en']]` | `None` |

### C.6. schemas.Token

**Bảng C.6. DTO `Token`.** Nguồn: [backend/app/models/schemas.py:58](../backend/app/models/schemas.py#L58). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `access_token` | `str` | `(bắt buộc)` |
| `token_type` | `str` | `(bắt buộc)` |
| `expires_in` | `Optional[int]` | `None` |
| `refresh_token` | `Optional[str]` | `None` |
| `refresh_expires_at` | `Optional[datetime]` | `None` |

### C.7. schemas.TokenData

**Bảng C.7. DTO `TokenData`.** Nguồn: [backend/app/models/schemas.py:66](../backend/app/models/schemas.py#L66). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `email` | `Optional[str]` | `None` |

### C.8. schemas.ChatMessage

**Bảng C.8. DTO `ChatMessage`.** Nguồn: [backend/app/models/schemas.py:71](../backend/app/models/schemas.py#L71). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `message` | `str` | `(bắt buộc)` |
| `context` | `Optional[str]` | `None` |
| `jlpt_level` | `Optional[str]` | `None` |
| `conversation_id` | `Optional[UUID]` | `None` |
| `response_language` | `Optional[Literal['vi', 'en']]` | `None` |

### C.9. schemas.ChatResponse

**Bảng C.9. DTO `ChatResponse`.** Nguồn: [backend/app/models/schemas.py:79](../backend/app/models/schemas.py#L79). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `answer` | `str` | `(bắt buộc)` |
| `jlpt_level` | `Optional[str]` | `None` |
| `grammar_points` | `Optional[List[Dict[str, Any]]]` | `None` |
| `translation` | `Optional[str]` | `None` |
| `sources` | `Optional[List[Dict[str, Any]]]` | `None` |
| `response_time` | `float` | `(bắt buộc)` |
| `conversation_id` | `Optional[UUID]` | `None` |

### C.10. schemas.ChatHistory

**Bảng C.10. DTO `ChatHistory`.** Nguồn: [backend/app/models/schemas.py:89](../backend/app/models/schemas.py#L89). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `id` | `int` | `(bắt buộc)` |
| `question` | `str` | `(bắt buộc)` |
| `answer` | `str` | `(bắt buộc)` |
| `jlpt_level` | `Optional[str]` | `None` |
| `grammar_points` | `Optional[List[Dict[str, Any]]]` | `None` |
| `translation` | `Optional[str]` | `None` |
| `sources` | `Optional[List[Dict[str, Any]]]` | `None` |
| `input_mode` | `Optional[str]` | `'text'` |
| `conversation_id` | `Optional[UUID]` | `None` |
| `scenario` | `Optional[str]` | `None` |
| `feedback` | `Optional[Dict[str, Any]]` | `None` |
| `created_at` | `datetime` | `(bắt buộc)` |

### C.11. schemas.ChatFolderCreate

**Bảng C.11. DTO `ChatFolderCreate`.** Nguồn: [backend/app/models/schemas.py:108](../backend/app/models/schemas.py#L108). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `name` | `str` | `(bắt buộc)` |

### C.12. schemas.ChatFolderUpdate

**Bảng C.12. DTO `ChatFolderUpdate`.** Nguồn: [backend/app/models/schemas.py:112](../backend/app/models/schemas.py#L112). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `name` | `str` | `(bắt buộc)` |

### C.13. schemas.ChatFolderOrder

**Bảng C.13. DTO `ChatFolderOrder`.** Nguồn: [backend/app/models/schemas.py:116](../backend/app/models/schemas.py#L116). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `folder_ids` | `List[UUID]` | `(bắt buộc)` |

### C.14. schemas.ChatConversationCreate

**Bảng C.14. DTO `ChatConversationCreate`.** Nguồn: [backend/app/models/schemas.py:120](../backend/app/models/schemas.py#L120). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `title` | `Optional[str]` | `None` |
| `mode` | `Literal['text', 'voice']` | `'text'` |
| `folder_id` | `Optional[UUID]` | `None` |

### C.15. schemas.ChatConversationRename

**Bảng C.15. DTO `ChatConversationRename`.** Nguồn: [backend/app/models/schemas.py:126](../backend/app/models/schemas.py#L126). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `title` | `str` | `(bắt buộc)` |

### C.16. schemas.ChatConversationPin

**Bảng C.16. DTO `ChatConversationPin`.** Nguồn: [backend/app/models/schemas.py:130](../backend/app/models/schemas.py#L130). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `is_pinned` | `bool` | `(bắt buộc)` |

### C.17. schemas.ChatConversationFolder

**Bảng C.17. DTO `ChatConversationFolder`.** Nguồn: [backend/app/models/schemas.py:134](../backend/app/models/schemas.py#L134). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `folder_id` | `Optional[UUID]` | `None` |

### C.18. schemas.GrammarAnalysisRequest

**Bảng C.18. DTO `GrammarAnalysisRequest`.** Nguồn: [backend/app/models/schemas.py:139](../backend/app/models/schemas.py#L139). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `text` | `str` | `Field(min_length=1, max_length=6000)` |
| `include_translation` | `bool` | `False` |
| `response_language` | `Optional[Literal['vi', 'en']]` | `None` |
| `stage` | `Literal['rules', 'full']` | `'full'` |

### C.19. schemas.GrammarAnalysisResponse

**Bảng C.19. DTO `GrammarAnalysisResponse`.** Nguồn: [backend/app/models/schemas.py:146](../backend/app/models/schemas.py#L146). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `text` | `str` | `(bắt buộc)` |
| `analysis_status` | `Literal['complete', 'partial']` | `'complete'` |
| `analysis_note` | `Optional[str]` | `None` |
| `analysis_source` | `Optional[str]` | `None` |
| `ai_status` | `Optional[str]` | `None` |
| `difficulty_details` | `Optional[Dict[str, Any]]` | `None` |
| `translation_check` | `Optional[Dict[str, Any]]` | `None` |
| `timings_ms` | `Dict[str, Any]` | `Field(default_factory=dict)` |
| `jlpt_level` | `str` | `(bắt buộc)` |
| `sentence_meaning` | `Optional[str]` | `None` |
| `vocabulary` | `List[Dict[str, Any]]` | `Field(default_factory=list)` |
| `grammar_patterns` | `List[Dict[str, Any]]` | `Field(default_factory=list)` |
| `grammar_points` | `List[Dict[str, Any]]` | `(bắt buộc)` |
| `translation` | `Optional[str]` | `None` |
| `difficulty_score` | `float` | `(bắt buộc)` |
| `suggestions` | `List[str]` | `(bắt buộc)` |

### C.20. schemas.GrammarTranslationReportRequest

**Bảng C.20. DTO `GrammarTranslationReportRequest`.** Nguồn: [backend/app/models/schemas.py:166](../backend/app/models/schemas.py#L166). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `text` | `str` | `Field(min_length=1, max_length=6000)` |
| `translation` | `str` | `Field(min_length=1, max_length=12000)` |
| `comment` | `str` | `Field(default='', max_length=1000)` |

### C.21. schemas.TranslationRequest

**Bảng C.21. DTO `TranslationRequest`.** Nguồn: [backend/app/models/schemas.py:172](../backend/app/models/schemas.py#L172). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `text` | `str` | `(bắt buộc)` |
| `source_lang` | `str` | `(bắt buộc)` |
| `target_lang` | `str` | `(bắt buộc)` |

### C.22. schemas.TranslationResponse

**Bảng C.22. DTO `TranslationResponse`.** Nguồn: [backend/app/models/schemas.py:178](../backend/app/models/schemas.py#L178). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `original_text` | `str` | `(bắt buộc)` |
| `translated_text` | `str` | `(bắt buộc)` |
| `source_lang` | `str` | `(bắt buộc)` |
| `target_lang` | `str` | `(bắt buộc)` |
| `confidence` | `float` | `(bắt buộc)` |

### C.23. schemas.Document

**Bảng C.23. DTO `Document`.** Nguồn: [backend/app/models/schemas.py:187](../backend/app/models/schemas.py#L187). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `scope` | `Literal['system', 'personal']` | `'system'` |
| `is_mine` | `bool` | `False` |
| `can_edit` | `bool` | `False` |
| `can_delete` | `bool` | `False` |
| `id` | `int` | `(bắt buộc)` |
| `title` | `str` | `(bắt buộc)` |
| `content` | `str` | `(bắt buộc)` |
| `document_type` | `str` | `(bắt buộc)` |
| `jlpt_level` | `Optional[str]` | `(bắt buộc)` |
| `tags` | `List[str]` | `Field(default_factory=list)` |
| `source_url` | `Optional[str]` | `(bắt buộc)` |
| `created_at` | `datetime` | `(bắt buộc)` |
| `updated_at` | `Optional[datetime]` | `None` |
| `embedding_id` | `Optional[str]` | `None` |
| `chunk_index` | `Optional[int]` | `None` |
| `relevance_score` | `Optional[float]` | `None` |
| `indexing_warning` | `Optional[str]` | `None` |

### C.24. schemas.DocumentSearchRequest

**Bảng C.24. DTO `DocumentSearchRequest`.** Nguồn: [backend/app/models/schemas.py:210](../backend/app/models/schemas.py#L210). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `mode` | `Literal['title', 'content', 'semantic']` | `'semantic'` |
| `sort` | `Literal['newest', 'oldest', 'alphabetical', 'alphabetical_desc', 'relevance']` | `'relevance'` |
| `tag` | `Optional[str]` | `Field(default=None, max_length=40)` |
| `scope` | `Literal['all', 'mine', 'system']` | `'all'` |
| `query` | `str` | `Field(..., min_length=1)` |
| `document_type` | `Optional[str]` | `None` |
| `jlpt_level` | `Optional[str]` | `None` |
| `limit` | `int` | `Field(default=10, ge=1, le=100)` |
| `offset` | `int` | `Field(default=0, ge=0)` |

### C.25. schemas.GrammarDocumentSuggestionsRequest

**Bảng C.25. DTO `GrammarDocumentSuggestionsRequest`.** Nguồn: [backend/app/models/schemas.py:222](../backend/app/models/schemas.py#L222). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `query` | `str` | `Field(default='', max_length=5000)` |
| `patterns` | `List[str]` | `Field(default_factory=list, max_length=30)` |
| `limit` | `int` | `Field(default=24, ge=1, le=100)` |
| `offset` | `int` | `Field(default=0, ge=0)` |

### C.26. schemas.DocumentSearchResult

**Bảng C.26. DTO `DocumentSearchResult`.** Nguồn: [backend/app/models/schemas.py:229](../backend/app/models/schemas.py#L229). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `scope` | `Literal['system', 'personal']` | `'system'` |
| `is_mine` | `bool` | `False` |
| `can_edit` | `bool` | `False` |
| `can_delete` | `bool` | `False` |
| `id` | `int` | `(bắt buộc)` |
| `title` | `str` | `(bắt buộc)` |
| `document_type` | `str` | `(bắt buộc)` |
| `jlpt_level` | `Optional[str]` | `None` |
| `content_preview` | `str` | `(bắt buộc)` |
| `content` | `str` | `(bắt buộc)` |
| `tags` | `List[str]` | `Field(default_factory=list)` |
| `source_url` | `Optional[str]` | `None` |
| `created_at` | `datetime` | `(bắt buộc)` |
| `updated_at` | `Optional[datetime]` | `None` |
| `embedding_id` | `Optional[str]` | `None` |
| `chunk_index` | `Optional[int]` | `None` |
| `relevance_score` | `float` | `Field(..., ge=0, le=1)` |

### C.27. schemas.LibrarySearchResponse

**Bảng C.27. DTO `LibrarySearchResponse`.** Nguồn: [backend/app/models/schemas.py:249](../backend/app/models/schemas.py#L249). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `results` | `List[DocumentSearchResult]` | `(bắt buộc)` |
| `total` | `int` | `0` |
| `fallback_used` | `bool` | `False` |

### C.28. schemas.DocumentListResponse

**Bảng C.28. DTO `DocumentListResponse`.** Nguồn: [backend/app/models/schemas.py:255](../backend/app/models/schemas.py#L255). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `items` | `List[Document]` | `(bắt buộc)` |
| `total` | `int` | `(bắt buộc)` |
| `limit` | `int` | `(bắt buộc)` |
| `offset` | `int` | `(bắt buộc)` |

### C.29. schemas.LibraryCategoriesResponse

**Bảng C.29. DTO `LibraryCategoriesResponse`.** Nguồn: [backend/app/models/schemas.py:262](../backend/app/models/schemas.py#L262). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `tags` | `List[str]` | `Field(default_factory=list)` |
| `personal_tags` | `List[str]` | `Field(default_factory=list)` |
| `document_types` | `List[str]` | `(bắt buộc)` |
| `jlpt_levels` | `List[str]` | `(bắt buộc)` |

### C.30. schemas.LibraryStatsResponse

**Bảng C.30. DTO `LibraryStatsResponse`.** Nguồn: [backend/app/models/schemas.py:269](../backend/app/models/schemas.py#L269). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `total_documents` | `int` | `(bắt buộc)` |
| `document_types` | `Dict[str, int]` | `Field(default_factory=dict)` |
| `jlpt_levels` | `Dict[str, int]` | `Field(default_factory=dict)` |
| `vector_chunks` | `int` | `(bắt buộc)` |

### C.31. schemas.DocumentFetchUrlRequest

**Bảng C.31. DTO `DocumentFetchUrlRequest`.** Nguồn: [backend/app/models/schemas.py:276](../backend/app/models/schemas.py#L276). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `document_type` | `Literal['vocabulary', 'grammar', 'kanji', 'conversation', 'lesson', 'culture', 'example']` | `'lesson'` |
| `extraction_mode` | `Literal['full', 'selected']` | `'full'` |
| `url` | `str` | `Field(..., min_length=1)` |

### C.32. schemas.DocumentFetchUrlResponse

**Bảng C.32. DTO `DocumentFetchUrlResponse`.** Nguồn: [backend/app/models/schemas.py:282](../backend/app/models/schemas.py#L282). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `extraction_mode` | `str` | `'full'` |
| `warnings` | `List[str]` | `Field(default_factory=list)` |
| `title` | `str` | `(bắt buộc)` |
| `content` | `str` | `(bắt buộc)` |
| `source_url` | `str` | `(bắt buộc)` |

### C.33. schemas.DocumentParseFileResponse

**Bảng C.33. DTO `DocumentParseFileResponse`.** Nguồn: [backend/app/models/schemas.py:290](../backend/app/models/schemas.py#L290). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `title` | `str` | `(bắt buộc)` |
| `content` | `str` | `(bắt buộc)` |
| `file_name` | `str` | `(bắt buộc)` |

### C.34. schemas.DocumentCreate

**Bảng C.34. DTO `DocumentCreate`.** Nguồn: [backend/app/models/schemas.py:296](../backend/app/models/schemas.py#L296). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `title` | `str` | `(bắt buộc)` |
| `content` | `str` | `(bắt buộc)` |
| `document_type` | `str` | `(bắt buộc)` |
| `jlpt_level` | `Optional[str]` | `None` |
| `tags` | `List[str]` | `Field(default_factory=list)` |
| `source_url` | `Optional[str]` | `None` |

### C.35. schemas.DocumentUpdate

**Bảng C.35. DTO `DocumentUpdate`.** Nguồn: [backend/app/models/schemas.py:320](../backend/app/models/schemas.py#L320). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `title` | `Optional[str]` | `None` |
| `content` | `Optional[str]` | `None` |
| `document_type` | `Optional[str]` | `None` |
| `jlpt_level` | `Optional[str]` | `None` |
| `tags` | `Optional[List[str]]` | `None` |
| `source_url` | `Optional[str]` | `None` |

### C.36. schemas.KanjiReadingBase

**Bảng C.36. DTO `KanjiReadingBase`.** Nguồn: [backend/app/models/schemas.py:350](../backend/app/models/schemas.py#L350). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `reading_type` | `KanjiReadingType` | `(bắt buộc)` |
| `reading` | `str` | `Field(..., min_length=1)` |
| `romaji` | `Optional[str]` | `None` |

### C.37. schemas.KanjiReading

**Bảng C.37. DTO `KanjiReading`.** Nguồn: [backend/app/models/schemas.py:360](../backend/app/models/schemas.py#L360). Kế thừa: `KanjiReadingBase`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `id` | `int` | `(bắt buộc)` |

### C.38. schemas.KanjiExampleBase

**Bảng C.38. DTO `KanjiExampleBase`.** Nguồn: [backend/app/models/schemas.py:367](../backend/app/models/schemas.py#L367). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `sentence` | `str` | `Field(..., min_length=1)` |
| `reading` | `str` | `Field(..., min_length=1)` |
| `romaji` | `Optional[str]` | `None` |
| `meaning_vi` | `Optional[str]` | `None` |

### C.39. schemas.KanjiExample

**Bảng C.39. DTO `KanjiExample`.** Nguồn: [backend/app/models/schemas.py:378](../backend/app/models/schemas.py#L378). Kế thừa: `KanjiExampleBase`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `id` | `int` | `(bắt buộc)` |

### C.40. schemas.KanjiCreate

**Bảng C.40. DTO `KanjiCreate`.** Nguồn: [backend/app/models/schemas.py:385](../backend/app/models/schemas.py#L385). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `character` | `str` | `Field(..., min_length=1, max_length=1)` |
| `meaning_vi` | `str` | `Field(..., min_length=1)` |
| `jlpt_level` | `JlptLevel` | `(bắt buộc)` |
| `stroke_count` | `Optional[int]` | `Field(default=None, gt=0)` |
| `readings` | `List[KanjiReadingCreate]` | `Field(default_factory=list)` |
| `examples` | `List[KanjiExampleCreate]` | `Field(default_factory=list)` |

### C.41. schemas.Kanji

**Bảng C.41. DTO `Kanji`.** Nguồn: [backend/app/models/schemas.py:394](../backend/app/models/schemas.py#L394). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `id` | `int` | `(bắt buộc)` |
| `character` | `str` | `(bắt buộc)` |
| `meaning_vi` | `str` | `(bắt buộc)` |
| `jlpt_level` | `JlptLevel` | `(bắt buộc)` |
| `stroke_count` | `Optional[int]` | `None` |
| `readings` | `List[KanjiReading]` | `Field(default_factory=list)` |
| `examples` | `List[KanjiExample]` | `Field(default_factory=list)` |
| `created_at` | `datetime` | `(bắt buộc)` |
| `updated_at` | `Optional[datetime]` | `None` |

### C.42. schemas.VocabularyKanjiBrief

**Bảng C.42. DTO `VocabularyKanjiBrief`.** Nguồn: [backend/app/models/schemas.py:409](../backend/app/models/schemas.py#L409). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `id` | `int` | `(bắt buộc)` |
| `character` | `str` | `(bắt buộc)` |
| `meaning_vi` | `str` | `(bắt buộc)` |
| `jlpt_level` | `JlptLevel` | `(bắt buộc)` |

### C.43. schemas.VocabularyCreate

**Bảng C.43. DTO `VocabularyCreate`.** Nguồn: [backend/app/models/schemas.py:419](../backend/app/models/schemas.py#L419). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `word` | `str` | `Field(..., min_length=1)` |
| `reading` | `str` | `Field(..., min_length=1)` |
| `romaji` | `Optional[str]` | `None` |
| `meaning_vi` | `str` | `Field(..., min_length=1)` |
| `jlpt_level` | `JlptLevel` | `(bắt buộc)` |
| `part_of_speech` | `Optional[str]` | `None` |
| `example_sentences` | `List[Any]` | `Field(default_factory=list)` |
| `kanji_ids` | `List[int]` | `Field(default_factory=list)` |

### C.44. schemas.Vocabulary

**Bảng C.44. DTO `Vocabulary`.** Nguồn: [backend/app/models/schemas.py:430](../backend/app/models/schemas.py#L430). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `id` | `int` | `(bắt buộc)` |
| `word` | `str` | `(bắt buộc)` |
| `reading` | `str` | `(bắt buộc)` |
| `romaji` | `Optional[str]` | `None` |
| `meaning_vi` | `str` | `(bắt buộc)` |
| `jlpt_level` | `JlptLevel` | `(bắt buộc)` |
| `part_of_speech` | `Optional[str]` | `None` |
| `example_sentences` | `List[Any]` | `Field(default_factory=list)` |
| `related_kanji` | `List[VocabularyKanjiBrief]` | `Field(default_factory=list)` |
| `created_at` | `datetime` | `(bắt buộc)` |
| `updated_at` | `Optional[datetime]` | `None` |

### C.45. schemas.VocabularyListResponse

**Bảng C.45. DTO `VocabularyListResponse`.** Nguồn: [backend/app/models/schemas.py:444](../backend/app/models/schemas.py#L444). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `items` | `List[Vocabulary]` | `(bắt buộc)` |
| `total` | `int` | `(bắt buộc)` |
| `limit` | `int` | `(bắt buộc)` |
| `offset` | `int` | `(bắt buộc)` |

### C.46. schemas.KanjiListResponse

**Bảng C.46. DTO `KanjiListResponse`.** Nguồn: [backend/app/models/schemas.py:451](../backend/app/models/schemas.py#L451). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `items` | `List[Kanji]` | `(bắt buộc)` |
| `total` | `int` | `(bắt buộc)` |
| `limit` | `int` | `(bắt buộc)` |
| `offset` | `int` | `(bắt buộc)` |

### C.47. schemas.KanjiStrokePoint

**Bảng C.47. DTO `KanjiStrokePoint`.** Nguồn: [backend/app/models/schemas.py:458](../backend/app/models/schemas.py#L458). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `x` | `float` | `(bắt buộc)` |
| `y` | `float` | `(bắt buộc)` |
| `timestamp` | `Optional[int]` | `None` |
| `time` | `Optional[int]` | `None` |
| `pressure` | `Optional[float]` | `Field(default=0.5, ge=0, le=1)` |
| `strokeId` | `Optional[Any]` | `None` |

### C.48. schemas.KanjiRecognitionRequest

**Bảng C.48. DTO `KanjiRecognitionRequest`.** Nguồn: [backend/app/models/schemas.py:467](../backend/app/models/schemas.py#L467). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `image_data` | `Optional[str]` | `None` |
| `strokes` | `Optional[List[List[KanjiStrokePoint]]]` | `None` |
| `target_kanji` | `Optional[str]` | `None` |
| `jlpt_level` | `Optional[JlptLevel]` | `None` |
| `lookup_mode` | `bool` | `False` |
| `cnn_only` | `bool` | `False` |
| `expected_strokes` | `Optional[int]` | `Field(default=None, ge=1, le=50)` |

### C.49. schemas.KanjiCorrectionRequest

**Bảng C.49. DTO `KanjiCorrectionRequest`.** Nguồn: [backend/app/models/schemas.py:477](../backend/app/models/schemas.py#L477). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `image_data` | `str` | `Field(..., min_length=1)` |
| `strokes` | `List[List[KanjiStrokePoint]]` | `Field(default_factory=list)` |
| `predicted_kanji` | `Optional[str]` | `None` |
| `correct_kanji` | `str` | `Field(..., min_length=1, max_length=1)` |
| `jlpt_level` | `Optional[JlptLevel]` | `None` |

### C.50. schemas.KanjiRecognitionPrediction

**Bảng C.50. DTO `KanjiRecognitionPrediction`.** Nguồn: [backend/app/models/schemas.py:485](../backend/app/models/schemas.py#L485). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `kanji` | `str` | `(bắt buộc)` |
| `confidence` | `float` | `Field(..., ge=0, le=1)` |
| `meaning` | `str` | `'Unknown'` |
| `onyomi` | `List[str]` | `Field(default_factory=list)` |
| `kunyomi` | `List[str]` | `Field(default_factory=list)` |
| `strokes` | `Optional[int]` | `None` |
| `stroke_count` | `Optional[int]` | `None` |
| `jlpt` | `Optional[JlptLevel]` | `None` |
| `radical` | `Optional[str]` | `None` |
| `structure` | `Optional[str]` | `None` |
| `reason` | `Optional[str]` | `None` |
| `reasons` | `List[str]` | `Field(default_factory=list)` |
| `model_confidence` | `Optional[float]` | `None` |
| `geometry_score` | `Optional[float]` | `None` |

### C.51. schemas.KanjiRecognitionResponse

**Bảng C.51. DTO `KanjiRecognitionResponse`.** Nguồn: [backend/app/models/schemas.py:503](../backend/app/models/schemas.py#L503). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `success` | `bool` | `True` |
| `predictions` | `List[KanjiRecognitionPrediction]` | `(bắt buộc)` |
| `engine` | `str` | `(bắt buộc)` |
| `isDemo` | `bool` | `False` |
| `sample_id` | `Optional[str]` | `None` |
| `message` | `Optional[str]` | `None` |
| `low_confidence` | `bool` | `False` |
| `score_kind` | `str` | `'ranking'` |

### C.52. schemas.KanjiModelInfoResponse

**Bảng C.52. DTO `KanjiModelInfoResponse`.** Nguồn: [backend/app/models/schemas.py:514](../backend/app/models/schemas.py#L514). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `engine` | `str` | `(bắt buộc)` |
| `available` | `bool` | `False` |
| `model_loaded` | `bool` | `(bắt buộc)` |
| `total_classes` | `int` | `0` |
| `classes_count` | `int` | `(bắt buộc)` |
| `model_path` | `Optional[str]` | `None` |
| `label_map_path` | `Optional[str]` | `None` |
| `missing_files` | `List[str]` | `Field(default_factory=list)` |
| `message` | `Optional[str]` | `None` |
| `supported_jlpt` | `List[JlptLevel]` | `(bắt buộc)` |
| `supported_kanji` | `List[str]` | `(bắt buộc)` |
| `dictionary_classes` | `int` | `0` |

### C.53. schemas.KanjiVGStroke

**Bảng C.53. DTO `KanjiVGStroke`.** Nguồn: [backend/app/models/schemas.py:531](../backend/app/models/schemas.py#L531). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `index` | `int` | `(bắt buộc)` |
| `path` | `str` | `(bắt buộc)` |
| `type` | `Optional[str]` | `None` |

### C.54. schemas.KanjiVGStrokeData

**Bảng C.54. DTO `KanjiVGStrokeData`.** Nguồn: [backend/app/models/schemas.py:537](../backend/app/models/schemas.py#L537). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `kanji` | `str` | `(bắt buộc)` |
| `viewBox` | `str` | `'0 0 109 109'` |
| `strokes` | `List[KanjiVGStroke]` | `Field(default_factory=list)` |
| `stroke_count` | `int` | `(bắt buộc)` |
| `jlpt` | `Optional[JlptLevel]` | `None` |
| `meaning_vi` | `Optional[str]` | `None` |
| `onyomi` | `List[str]` | `Field(default_factory=list)` |
| `kunyomi` | `List[str]` | `Field(default_factory=list)` |
| `source` | `str` | `'KanjiVG'` |
| `license` | `str` | `'CC BY-SA 3.0'` |
| `source_url` | `str` | `'https://kanjivg.tagaini.net'` |

### C.55. schemas.KanjiVGMetadata

**Bảng C.55. DTO `KanjiVGMetadata`.** Nguồn: [backend/app/models/schemas.py:551](../backend/app/models/schemas.py#L551). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `kanji` | `str` | `(bắt buộc)` |
| `stroke_count` | `int` | `(bắt buộc)` |
| `jlpt` | `Optional[JlptLevel]` | `None` |
| `meaning_vi` | `Optional[str]` | `None` |
| `onyomi` | `List[str]` | `Field(default_factory=list)` |
| `kunyomi` | `List[str]` | `Field(default_factory=list)` |
| `source` | `str` | `'KanjiVG'` |
| `license` | `str` | `'CC BY-SA 3.0'` |
| `source_url` | `str` | `'https://kanjivg.tagaini.net'` |

### C.56. schemas.SupportedKanjiVGResponse

**Bảng C.56. DTO `SupportedKanjiVGResponse`.** Nguồn: [backend/app/models/schemas.py:563](../backend/app/models/schemas.py#L563). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `kanji` | `List[str]` | `(bắt buộc)` |
| `total` | `int` | `(bắt buộc)` |
| `source` | `str` | `'KanjiVG'` |
| `license` | `str` | `'CC BY-SA 3.0'` |
| `source_url` | `str` | `'https://kanjivg.tagaini.net'` |

### C.57. schemas.DocumentSearchResponse

**Bảng C.57. DTO `DocumentSearchResponse`.** Nguồn: [backend/app/models/schemas.py:571](../backend/app/models/schemas.py#L571). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `documents` | `List[Document]` | `(bắt buộc)` |
| `total_count` | `int` | `(bắt buộc)` |
| `query` | `str` | `(bắt buộc)` |

### C.58. schemas.LearningSession

**Bảng C.58. DTO `LearningSession`.** Nguồn: [backend/app/models/schemas.py:578](../backend/app/models/schemas.py#L578). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `id` | `int` | `(bắt buộc)` |
| `session_type` | `str` | `(bắt buộc)` |
| `topic` | `Optional[str]` | `(bắt buộc)` |
| `difficulty_level` | `Optional[str]` | `(bắt buộc)` |
| `duration_minutes` | `Optional[int]` | `(bắt buộc)` |
| `questions_answered` | `int` | `(bắt buộc)` |
| `correct_answers` | `int` | `(bắt buộc)` |
| `created_at` | `datetime` | `(bắt buộc)` |
| `completed_at` | `Optional[datetime]` | `(bắt buộc)` |

### C.59. schemas.LearningSessionCreate

**Bảng C.59. DTO `LearningSessionCreate`.** Nguồn: [backend/app/models/schemas.py:593](../backend/app/models/schemas.py#L593). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `session_type` | `str` | `(bắt buộc)` |
| `topic` | `Optional[str]` | `None` |
| `difficulty_level` | `Optional[str]` | `None` |

### C.60. schemas.LearningSessionUpdate

**Bảng C.60. DTO `LearningSessionUpdate`.** Nguồn: [backend/app/models/schemas.py:599](../backend/app/models/schemas.py#L599). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `duration_minutes` | `Optional[int]` | `None` |
| `questions_answered` | `Optional[int]` | `None` |
| `correct_answers` | `Optional[int]` | `None` |
| `completed_at` | `Optional[datetime]` | `None` |

### C.61. schemas.ErrorResponse

**Bảng C.61. DTO `ErrorResponse`.** Nguồn: [backend/app/models/schemas.py:607](../backend/app/models/schemas.py#L607). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `detail` | `str` | `(bắt buộc)` |
| `error_code` | `Optional[str]` | `None` |

### C.62. dictionary.DictionarySource

**Bảng C.62. DTO `DictionarySource`.** Nguồn: [backend/app/models/dictionary.py:7](../backend/app/models/dictionary.py#L7). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `name` | `str` | `(bắt buộc)` |
| `id` | `Optional[str]` | `None` |
| `jmdict_id` | `Optional[int]` | `None` |
| `dataset_version` | `Optional[str]` | `None` |
| `license` | `Optional[str]` | `None` |
| `url` | `Optional[str]` | `None` |
| `community_level` | `bool` | `False` |
| `source_level` | `Optional[JlptLevel]` | `None` |

### C.63. dictionary.DictionaryMeaning

**Bảng C.63. DTO `DictionaryMeaning`.** Nguồn: [backend/app/models/dictionary.py:18](../backend/app/models/dictionary.py#L18). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `language` | `Literal['vi', 'en']` | `(bắt buộc)` |
| `text` | `str` | `(bắt buộc)` |
| `status` | `Literal['reviewed', 'automatic', 'missing', 'source']` | `(bắt buộc)` |
| `source` | `DictionarySource` | `(bắt buộc)` |
| `generation` | `Optional[dict[str, Any]]` | `None` |

### C.64. dictionary.DictionaryEntry

**Bảng C.64. DTO `DictionaryEntry`.** Nguồn: [backend/app/models/dictionary.py:26](../backend/app/models/dictionary.py#L26). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `id` | `int` | `(bắt buộc)` |
| `word` | `str` | `(bắt buộc)` |
| `reading` | `str` | `(bắt buộc)` |
| `romaji` | `Optional[str]` | `None` |
| `jlpt_level` | `JlptLevel` | `(bắt buộc)` |
| `part_of_speech` | `Optional[str]` | `None` |
| `pos` | `list[str]` | `Field(default_factory=list)` |
| `meaning_vi` | `Optional[str]` | `None` |
| `meaning_en` | `Optional[str]` | `None` |
| `meaning_vi_status` | `Literal['reviewed', 'automatic', 'missing']` | `(bắt buộc)` |
| `display_meaning` | `str` | `(bắt buộc)` |
| `display_language` | `Literal['vi', 'en']` | `(bắt buộc)` |
| `meanings` | `list[DictionaryMeaning]` | `(bắt buộc)` |
| `source` | `DictionarySource` | `(bắt buộc)` |
| `notices` | `list[str]` | `(bắt buộc)` |
| `translation_enabled` | `bool` | `(bắt buộc)` |
| `examples` | `list[dict[str, Any]]` | `Field(default_factory=list)` |
| `related_kanji` | `list[dict[str, Any]]` | `Field(default_factory=list)` |
| `other_forms` | `list[str]` | `Field(default_factory=list)` |
| `other_readings` | `list[str]` | `Field(default_factory=list)` |

### C.65. dictionary.DictionaryPage

**Bảng C.65. DTO `DictionaryPage`.** Nguồn: [backend/app/models/dictionary.py:49](../backend/app/models/dictionary.py#L49). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `items` | `list[DictionaryEntry]` | `(bắt buộc)` |
| `total` | `int` | `(bắt buộc)` |
| `limit` | `int` | `(bắt buộc)` |
| `offset` | `int` | `(bắt buộc)` |

### C.66. dictionary.DictionaryTranslation

**Bảng C.66. DTO `DictionaryTranslation`.** Nguồn: [backend/app/models/dictionary.py:56](../backend/app/models/dictionary.py#L56). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `translation` | `Literal['cached', 'disabled', 'unavailable', 'generated']` | `(bắt buộc)` |
| `entry` | `DictionaryEntry` | `(bắt buộc)` |

### C.67. auth.RefreshRequest

**Bảng C.67. DTO `RefreshRequest`.** Nguồn: [backend/app/api/auth.py:28](../backend/app/api/auth.py#L28). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `refresh_token` | `str` | `Field(min_length=1, max_length=512)` |

### C.68. chat_feedback.FeedbackRequest

**Bảng C.68. DTO `FeedbackRequest`.** Nguồn: [backend/app/api/chat_feedback.py:12](../backend/app/api/chat_feedback.py#L12). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `rating` | `Literal['helpful', 'incorrect']` | `(bắt buộc)` |
| `comment` | `str` | `Field(default='', max_length=1000)` |

### C.69. daily.AnswerRequest

**Bảng C.69. DTO `AnswerRequest`.** Nguồn: [backend/app/api/daily.py:36](../backend/app/api/daily.py#L36). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `answer` | `Any` | `(bắt buộc)` |
| `time_spent_ms` | `int` | `Field(default=0, ge=0, le=3600000)` |

### C.70. flashcards.CardInput

**Bảng C.70. DTO `CardInput`.** Nguồn: [backend/app/api/flashcards.py:22](../backend/app/api/flashcards.py#L22). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `id` | `int &#124; None` | `Field(None, gt=0)` |
| `front` | `str` | `Field(min_length=1, max_length=1000)` |
| `back` | `str` | `Field(min_length=1, max_length=2000)` |
| `reading` | `str` | `Field('', max_length=500)` |
| `note` | `str` | `Field('', max_length=2000)` |

### C.71. flashcards.DeckInput

**Bảng C.71. DTO `DeckInput`.** Nguồn: [backend/app/api/flashcards.py:31](../backend/app/api/flashcards.py#L31). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `title` | `str` | `Field(min_length=1, max_length=160)` |
| `description` | `str` | `Field('', max_length=2000)` |
| `jlpt_level` | `Level &#124; None` | `None` |
| `topic` | `str` | `Field('', max_length=100)` |
| `cards` | `list[CardInput]` | `Field(default_factory=list, max_length=500)` |

### C.72. flashcards.CardsInput

**Bảng C.72. DTO `CardsInput`.** Nguồn: [backend/app/api/flashcards.py:40](../backend/app/api/flashcards.py#L40). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `cards` | `list[CardInput]` | `Field(max_length=500)` |

### C.73. flashcards.StarInput

**Bảng C.73. DTO `StarInput`.** Nguồn: [backend/app/api/flashcards.py:44](../backend/app/api/flashcards.py#L44). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `starred` | `bool` | `(bắt buộc)` |

### C.74. flashcards.OrderInput

**Bảng C.74. DTO `OrderInput`.** Nguồn: [backend/app/api/flashcards.py:48](../backend/app/api/flashcards.py#L48). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `card_ids` | `list[int]` | `Field(max_length=500)` |

### C.75. flashcards.ReviewItem

**Bảng C.75. DTO `ReviewItem`.** Nguồn: [backend/app/api/flashcards.py:52](../backend/app/api/flashcards.py#L52). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `card_id` | `int` | `Field(gt=0)` |
| `correct` | `bool` | `(bắt buộc)` |

### C.76. flashcards.ReviewInput

**Bảng C.76. DTO `ReviewInput`.** Nguồn: [backend/app/api/flashcards.py:57](../backend/app/api/flashcards.py#L57). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `request_id` | `str` | `Field(min_length=8, max_length=64, pattern='^[A-Za-z0-9_-]+$')` |
| `mode` | `Literal['flip']` | `'flip'` |
| `duration_seconds` | `int` | `Field(ge=0, le=14400)` |
| `results` | `list[ReviewItem]` | `Field(min_length=1, max_length=500)` |

### C.77. flashcards.TextInput

**Bảng C.77. DTO `TextInput`.** Nguồn: [backend/app/api/flashcards.py:64](../backend/app/api/flashcards.py#L64). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `text` | `str` | `Field(max_length=500000)` |
| `field_separator` | `str` | `Field('\t', min_length=1, max_length=10)` |
| `card_separator` | `str` | `Field('\n', min_length=1, max_length=10)` |

### C.78. flashcards.LegacyDeck

**Bảng C.78. DTO `LegacyDeck`.** Nguồn: [backend/app/api/flashcards.py:70](../backend/app/api/flashcards.py#L70). Kế thừa: `DeckInput`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `local_id` | `str` | `Field(min_length=1, max_length=180)` |

### C.79. flashcards.TransferInput

**Bảng C.79. DTO `TransferInput`.** Nguồn: [backend/app/api/flashcards.py:74](../backend/app/api/flashcards.py#L74). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `confirmed` | `Literal[True]` | `(bắt buộc)` |
| `source` | `Literal['web', 'mobile']` | `(bắt buộc)` |
| `decks` | `list[LegacyDeck]` | `Field(min_length=1, max_length=100)` |

### C.80. flashcards.QuickInput

**Bảng C.80. DTO `QuickInput`.** Nguồn: [backend/app/api/flashcards.py:87](../backend/app/api/flashcards.py#L87). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `source` | `Literal['kanji', 'vocabulary']` | `(bắt buộc)` |
| `level` | `Level` | `(bắt buộc)` |
| `group` | `int` | `Field(0, ge=0, le=10000)` |
| `title` | `str` | `Field(min_length=1, max_length=160)` |

### C.81. flashcards.AssessmentInput

**Bảng C.81. DTO `AssessmentInput`.** Nguồn: [backend/app/api/flashcards.py:94](../backend/app/api/flashcards.py#L94). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `request_id` | `str` | `Field(min_length=8, max_length=64, pattern='^[A-Za-z0-9_-]+$')` |
| `deck_id` | `int` | `Field(gt=0)` |
| `mode` | `Literal['learn', 'test']` | `(bắt buộc)` |
| `count` | `int` | `Field(20, ge=1, le=100)` |
| `types` | `list[Literal['choice', 'typed', 'true_false', 'match']]` | `Field(default_factory=lambda: ['choice', 'typed'], min_length=1, max_length=4)` |
| `round_index` | `int` | `Field(0, ge=0, le=10000)` |

### C.82. flashcards.AssessmentAnswer

**Bảng C.82. DTO `AssessmentAnswer`.** Nguồn: [backend/app/api/flashcards.py:103](../backend/app/api/flashcards.py#L103). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `question_id` | `str` | `Field(min_length=1, max_length=36)` |
| `answer` | `str &#124; bool &#124; dict[str, str]` | `(bắt buộc)` |

### C.83. flashcards.AssessmentSubmit

**Bảng C.83. DTO `AssessmentSubmit`.** Nguồn: [backend/app/api/flashcards.py:115](../backend/app/api/flashcards.py#L115). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `duration_seconds` | `int` | `Field(ge=0, le=14400)` |
| `answers` | `list[AssessmentAnswer]` | `Field(min_length=1, max_length=500)` |

### C.84. game.Flashcard

**Bảng C.84. DTO `Flashcard`.** Nguồn: [backend/app/api/game.py:8](../backend/app/api/game.py#L8). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `front` | `str` | `(bắt buộc)` |
| `back` | `str` | `(bắt buộc)` |

### C.85. game.FlashcardCreate

**Bảng C.85. DTO `FlashcardCreate`.** Nguồn: [backend/app/api/game.py:12](../backend/app/api/game.py#L12). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `cards` | `List[Flashcard]` | `(bắt buộc)` |

### C.86. game.Question

**Bảng C.86. DTO `Question`.** Nguồn: [backend/app/api/game.py:76](../backend/app/api/game.py#L76). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `question` | `str` | `(bắt buộc)` |
| `options` | `List[str]` | `(bắt buộc)` |
| `answer` | `str` | `(bắt buộc)` |

### C.87. game.QuizCreateRequest

**Bảng C.87. DTO `QuizCreateRequest`.** Nguồn: [backend/app/api/game.py:81](../backend/app/api/game.py#L81). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `questions` | `List[Question]` | `(bắt buộc)` |

### C.88. game.AnswerRequest

**Bảng C.88. DTO `AnswerRequest`.** Nguồn: [backend/app/api/game.py:84](../backend/app/api/game.py#L84). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `question` | `str` | `(bắt buộc)` |
| `selected` | `str` | `(bắt buộc)` |
| `correct` | `str` | `(bắt buộc)` |

### C.89. grammar_lessons.ProgressRequest

**Bảng C.89. DTO `ProgressRequest`.** Nguồn: [backend/app/api/grammar_lessons.py:62](../backend/app/api/grammar_lessons.py#L62). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `status` | `Literal['not_started', 'studied', 'mastered']` | `'studied'` |

### C.90. grammar_practice.SessionRequest

**Bảng C.90. DTO `SessionRequest`.** Nguồn: [backend/app/api/grammar_practice.py:22](../backend/app/api/grammar_practice.py#L22). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `jlpt_level` | `str` | `(bắt buộc)` |
| `grammar_rule_id` | `Optional[int]` | `None` |
| `question_types` | `List[str]` | `Field(min_length=1)` |
| `count` | `int` | `Field(ge=1, le=50)` |
| `generated_set_id` | `Optional[int]` | `None` |
| `mode` | `Literal['bank', 'ai', 'mixed']` | `'bank'` |
| `question_ids` | `Optional[List[int]]` | `None` |

### C.91. grammar_practice.AnswerRequest

**Bảng C.91. DTO `AnswerRequest`.** Nguồn: [backend/app/api/grammar_practice.py:32](../backend/app/api/grammar_practice.py#L32). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `question_id` | `int` | `(bắt buộc)` |
| `answer` | `Any` | `(bắt buộc)` |
| `time_spent_ms` | `int` | `Field(default=0, ge=0, le=3600000)` |

### C.92. grammar_practice.GenerateRequest

**Bảng C.92. DTO `GenerateRequest`.** Nguồn: [backend/app/api/grammar_practice.py:38](../backend/app/api/grammar_practice.py#L38). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `jlpt_level` | `str` | `(bắt buộc)` |
| `grammar_rule_id` | `int` | `(bắt buộc)` |
| `question_type` | `str` | `(bắt buộc)` |
| `count` | `int` | `Field(ge=1, le=50)` |

### C.93. grammar_practice.LibraryGenerateRequest

**Bảng C.93. DTO `LibraryGenerateRequest`.** Nguồn: [backend/app/api/grammar_practice.py:45](../backend/app/api/grammar_practice.py#L45). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `document_id` | `int` | `(bắt buộc)` |
| `jlpt_level` | `str` | `(bắt buộc)` |
| `question_type` | `str` | `(bắt buộc)` |
| `count` | `int` | `Field(ge=1, le=50)` |

### C.94. grammar_practice.RenameSet

**Bảng C.94. DTO `RenameSet`.** Nguồn: [backend/app/api/grammar_practice.py:321](../backend/app/api/grammar_practice.py#L321). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `title` | `str` | `Field(min_length=1, max_length=120)` |

### C.95. internship.StartInterviewRequest

**Bảng C.95. DTO `StartInterviewRequest`.** Nguồn: [backend/app/api/internship.py:17](../backend/app/api/internship.py#L17). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `industry_id` | `str` | `Field(default='it', description='ID của ngành nghề (it, hospitality, kaigo, engineering, manufacturing, business)')` |
| `target_level` | `Optional[int]` | `Field(default=1, ge=1, le=5)` |

### C.96. internship.StartInterviewWithCVRequest

**Bảng C.96. DTO `StartInterviewWithCVRequest`.** Nguồn: [backend/app/api/internship.py:22](../backend/app/api/internship.py#L22). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `industry_id` | `str` | `Field(default='it', description='ID của ngành nghề')` |
| `cv_text` | `str` | `Field(min_length=10, description='Nội dung văn bản CV của ứng viên')` |
| `parsed_cv` | `Optional[Dict[str, Any]]` | `None` |

### C.97. internship.ParseCVTextRequest

**Bảng C.97. DTO `ParseCVTextRequest`.** Nguồn: [backend/app/api/internship.py:28](../backend/app/api/internship.py#L28). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `cv_text` | `str` | `Field(min_length=10, description='Nội dung văn bản CV')` |

### C.98. internship.StartWorkplaceRequest

**Bảng C.98. DTO `StartWorkplaceRequest`.** Nguồn: [backend/app/api/internship.py:32](../backend/app/api/internship.py#L32). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `industry_id` | `str` | `(bắt buộc)` |
| `scenario_id` | `str` | `(bắt buộc)` |

### C.99. internship.TurnAnswerRequest

**Bảng C.99. DTO `TurnAnswerRequest`.** Nguồn: [backend/app/api/internship.py:37](../backend/app/api/internship.py#L37). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `user_response` | `str` | `Field(min_length=1, max_length=2000, description='Câu trả lời của người học')` |

### C.100. kanji_notes.NoteRequest

**Bảng C.100. DTO `NoteRequest`.** Nguồn: [backend/app/api/kanji_notes.py:29](../backend/app/api/kanji_notes.py#L29). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `sino_vietnamese` | `str` | `Field(default='', max_length=80)` |
| `meaning_vi` | `str` | `Field(default='', max_length=2000)` |
| `mnemonic` | `str` | `Field(default='', max_length=2000)` |

### C.101. kanji_study.ReviewRequest

**Bảng C.101. DTO `ReviewRequest`.** Nguồn: [backend/app/api/kanji_study.py:24](../backend/app/api/kanji_study.py#L24). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `method` | `Literal['review', 'quiz']` | `'review'` |

### C.102. kanji_writing.Point

**Bảng C.102. DTO `Point`.** Nguồn: [backend/app/api/kanji_writing.py:22](../backend/app/api/kanji_writing.py#L22). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `x` | `FiniteFloat` | `Field(ge=-10000, le=10000)` |
| `y` | `FiniteFloat` | `Field(ge=-10000, le=10000)` |

### C.103. kanji_writing.WritingRequest

**Bảng C.103. DTO `WritingRequest`.** Nguồn: [backend/app/api/kanji_writing.py:27](../backend/app/api/kanji_writing.py#L27). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `kanji` | `str` | `Field(min_length=1, max_length=1)` |
| `strokes` | `list[list[Point]]` | `Field(max_length=40)` |
| `final` | `bool` | `False` |
| `mode` | `Literal['practice', 'test']` | `'practice'` |
| `strictness` | `Literal['very_easy', 'easy', 'standard', 'strict', 'very_strict']` | `'standard'` |
| `attempt_id` | `uuid.UUID &#124; None` | `None` |
| `include_recognizer_warning` | `bool` | `False` |
| `elapsed_seconds` | `int` | `Field(default=0, ge=0, le=3600)` |

### C.104. kanji_writing.WritingReportRequest

**Bảng C.104. DTO `WritingReportRequest`.** Nguồn: [backend/app/api/kanji_writing.py:46](../backend/app/api/kanji_writing.py#L46). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `attempt_id` | `uuid.UUID` | `(bắt buộc)` |
| `report_id` | `uuid.UUID` | `(bắt buộc)` |
| `strokes` | `list[list[Point]]` | `Field(max_length=40)` |
| `comment` | `str` | `Field(default='', max_length=2000)` |
| `confirmed` | `bool` | `False` |

### C.105. learning.GoalRequest

**Bảng C.105. DTO `GoalRequest`.** Nguồn: [backend/app/api/learning.py:58](../backend/app/api/learning.py#L58). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `study_days` | `int` | `Field(ge=1, le=7)` |
| `lessons` | `int` | `Field(ge=1, le=100)` |

### C.106. listening.ListeningAnswer

**Bảng C.106. DTO `ListeningAnswer`.** Nguồn: [backend/app/api/listening.py:25](../backend/app/api/listening.py#L25). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `question_id` | `str` | `Field(min_length=1, max_length=80)` |
| `answer` | `str` | `Field(max_length=1000)` |

### C.107. listening.ListeningAttemptRequest

**Bảng C.107. DTO `ListeningAttemptRequest`.** Nguồn: [backend/app/api/listening.py:30](../backend/app/api/listening.py#L30). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `mode` | `Literal['dictation', 'cloze', 'comprehension']` | `(bắt buộc)` |
| `revision` | `str` | `Field(min_length=1, max_length=64)` |
| `answers` | `list[ListeningAnswer]` | `Field(min_length=1, max_length=50)` |
| `duration_ms` | `int` | `Field(default=0, ge=0, le=86400000)` |

### C.108. listening.LibraryDraftRequest

**Bảng C.108. DTO `LibraryDraftRequest`.** Nguồn: [backend/app/api/listening.py:78](../backend/app/api/listening.py#L78). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `document_id` | `int` | `(bắt buộc)` |
| `topic` | `Optional[str]` | `Field(default=None, max_length=80)` |

### C.109. listening.SubtitleParseRequest

**Bảng C.109. DTO `SubtitleParseRequest`.** Nguồn: [backend/app/api/listening.py:83](../backend/app/api/listening.py#L83). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `url` | `str` | `Field(min_length=1, max_length=500)` |
| `subtitles` | `str` | `Field(default='', max_length=1048576)` |

### C.110. listening.VideoSegment

**Bảng C.110. DTO `VideoSegment`.** Nguồn: [backend/app/api/listening.py:88](../backend/app/api/listening.py#L88). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `start_ms` | `int` | `Field(ge=0)` |
| `end_ms` | `int` | `Field(ge=0)` |
| `ja` | `str` | `Field(min_length=1, max_length=1000)` |
| `vi` | `str` | `Field(default='', max_length=1000)` |

### C.111. listening.VideoSaveRequest

**Bảng C.111. DTO `VideoSaveRequest`.** Nguồn: [backend/app/api/listening.py:95](../backend/app/api/listening.py#L95). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `url` | `str` | `Field(min_length=1, max_length=500)` |
| `title` | `str` | `Field(min_length=1, max_length=200)` |
| `jlpt_level` | `Literal['N5', 'N4', 'N3', 'N2', 'N1']` | `(bắt buộc)` |
| `topic` | `str` | `Field(min_length=1, max_length=80)` |
| `source_note` | `str` | `Field(default='', max_length=2000)` |
| `segments` | `list[VideoSegment]` | `Field(default_factory=list, max_length=50)` |
| `subtitle_source` | `Literal['user', 'ai']` | `'user'` |

### C.112. listening.LibraryLessonSaveRequest

**Bảng C.112. DTO `LibraryLessonSaveRequest`.** Nguồn: [backend/app/api/listening.py:142](../backend/app/api/listening.py#L142). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `document_id` | `int` | `(bắt buộc)` |
| `title` | `str` | `Field(min_length=1, max_length=200)` |
| `description` | `str` | `Field(default='', max_length=1000)` |
| `jlpt_level` | `str` | `(bắt buộc)` |
| `topic` | `str` | `Field(min_length=1, max_length=80)` |
| `segments` | `list[dict[str, Any]]` | `Field(min_length=4, max_length=10)` |

### C.113. minigame_learning.EventRequest

**Bảng C.113. DTO `EventRequest`.** Nguồn: [backend/app/api/minigame_learning.py:11](../backend/app/api/minigame_learning.py#L11). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `event_id` | `str` | `Field(min_length=1, max_length=180)` |
| `game` | `Literal['falling', 'shiritori', 'cipher', 'memory', 'battle', 'workshop', 'wordsearch', 'ninja', 'missing', 'review']` | `(bắt buộc)` |
| `level` | `Literal['N5', 'N4', 'N3', 'N2', 'N1']` | `(bắt buộc)` |
| `source_type` | `Literal['kanji', 'word', 'kana', 'mechanic']` | `(bắt buộc)` |
| `source_id` | `str` | `Field(min_length=1, max_length=80)` |
| `action` | `Literal['wrong', 'reviewed']` | `(bắt buộc)` |
| `answer` | `str` | `Field(default='', max_length=120)` |

### C.114. minigame_learning.SyncRequest

**Bảng C.114. DTO `SyncRequest`.** Nguồn: [backend/app/api/minigame_learning.py:19](../backend/app/api/minigame_learning.py#L19). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `events` | `list[EventRequest]` | `Field(min_length=1, max_length=100)` |

### C.115. minigame_rewards.StartRound

**Bảng C.115. DTO `StartRound`.** Nguồn: [backend/app/api/minigame_rewards.py:15](../backend/app/api/minigame_rewards.py#L15). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `user_id` | `int` | `Field(gt=0)` |
| `client_id` | `str` | `Field(min_length=1, max_length=180)` |
| `game` | `Literal['falling', 'shiritori', 'cipher', 'memory', 'battle', 'workshop', 'wordsearch', 'ninja', 'missing']` | `(bắt buộc)` |
| `level` | `Literal['N5', 'N4', 'N3', 'N2', 'N1']` | `(bắt buộc)` |

### C.116. minigame_rewards.FinishRound

**Bảng C.116. DTO `FinishRound`.** Nguồn: [backend/app/api/minigame_rewards.py:23](../backend/app/api/minigame_rewards.py#L23). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `correct` | `int` | `Field(ge=0, le=500, strict=True)` |
| `mistakes` | `int` | `Field(ge=0, le=500, strict=True)` |
| `elapsed_ms` | `int` | `Field(ge=0, le=7200000, strict=True)` |
| `reason` | `Literal['lives', 'completed', 'exhausted', 'endsN', 'quit']` | `(bắt buộc)` |

### C.117. placement.StartRequest

**Bảng C.117. DTO `StartRequest`.** Nguồn: [backend/app/api/placement.py:23](../backend/app/api/placement.py#L23). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `language` | `Literal['vi', 'en']` | `'vi'` |
| `mode` | `Literal['adaptive', 'confirmation'] &#124; None` | `None` |
| `selected_level` | `Literal['N5', 'N4', 'N3', 'N2', 'N1'] &#124; None` | `None` |

### C.118. placement.AnswerRequest

**Bảng C.118. DTO `AnswerRequest`.** Nguồn: [backend/app/api/placement.py:29](../backend/app/api/placement.py#L29). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `question_key` | `str` | `Field(min_length=1, max_length=150)` |
| `answer` | `str &#124; bool &#124; list[str]` | `Field(union_mode='left_to_right')` |
| `revision` | `int &#124; None` | `Field(default=None, ge=0)` |

### C.119. placement.SkillScore

**Bảng C.119. DTO `SkillScore`.** Nguồn: [backend/app/api/placement.py:44](../backend/app/api/placement.py#L44). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `total` | `int` | `(bắt buộc)` |
| `correct` | `int` | `(bắt buộc)` |
| `score` | `int &#124; None` | `(bắt buộc)` |

### C.120. placement.PlacementResult

**Bảng C.120. DTO `PlacementResult`.** Nguồn: [backend/app/api/placement.py:53](../backend/app/api/placement.py#L53). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `recommended_level` | `str` | `(bắt buộc)` |
| `estimated_up_to` | `str` | `(bắt buộc)` |
| `data_ceiling` | `str` | `(bắt buộc)` |
| `skill_scores` | `dict[Skill, SkillScore]` | `(bắt buộc)` |
| `evidence` | `dict[str, dict[Skill, dict[str, int]]]` | `(bắt buộc)` |
| `strengths` | `list[Skill]` | `(bắt buộc)` |
| `weaknesses` | `list[Skill]` | `(bắt buộc)` |
| `focus_skills` | `list[Skill]` | `(bắt buộc)` |
| `foundation_needed` | `bool` | `(bắt buộc)` |
| `is_estimate` | `bool` | `(bắt buộc)` |
| `stop_reason` | `str` | `(bắt buộc)` |
| `estimated_level` | `str &#124; None` | `None` |
| `selected_level` | `str &#124; None` | `None` |
| `suggested_level` | `str &#124; None` | `None` |
| `total_score` | `float &#124; None` | `None` |
| `is_demo` | `bool` | `False` |
| `evidence_status` | `str` | `'legacy'` |
| `outcome` | `str &#124; None` | `None` |
| `next_level` | `str &#124; None` | `None` |
| `scoring_version` | `str &#124; None` | `None` |
| `estimation_version` | `str &#124; None` | `None` |

### C.121. placement.Choice

**Bảng C.121. DTO `Choice`.** Nguồn: [backend/app/api/placement.py:77](../backend/app/api/placement.py#L77). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `id` | `str` | `(bắt buộc)` |
| `text` | `str` | `(bắt buộc)` |

### C.122. placement.PlacementQuestion

**Bảng C.122. DTO `PlacementQuestion`.** Nguồn: [backend/app/api/placement.py:82](../backend/app/api/placement.py#L82). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `key` | `str` | `(bắt buộc)` |
| `skill` | `Skill` | `(bắt buộc)` |
| `level` | `str` | `(bắt buộc)` |
| `question_type` | `Literal['mcq', 'fill_blank', 'reorder', 'true_false', 'conjugation', 'listening']` | `(bắt buộc)` |
| `prompt` | `str` | `(bắt buộc)` |
| `prompt_key` | `str &#124; None` | `None` |
| `options` | `list[str] &#124; None` | `None` |
| `tokens` | `list[str] &#124; None` | `None` |
| `statement` | `str &#124; None` | `None` |
| `base_form` | `str &#124; None` | `None` |
| `target_form` | `str &#124; None` | `None` |
| `lesson_id` | `int &#124; None` | `None` |
| `start_ms` | `float &#124; None` | `None` |
| `end_ms` | `float &#124; None` | `None` |
| `choices` | `list[Choice] &#124; None` | `None` |
| `item_id` | `int &#124; None` | `None` |
| `revision` | `int` | `0` |
| `user_answer` | `str &#124; bool &#124; list[str] &#124; None` | `None` |
| `passage` | `str &#124; None` | `None` |
| `stimulus_key` | `str &#124; None` | `None` |
| `audio_url` | `str &#124; None` | `None` |

### C.123. placement.AttemptResponse

**Bảng C.123. DTO `AttemptResponse`.** Nguồn: [backend/app/api/placement.py:106](../backend/app/api/placement.py#L106). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `id` | `int` | `(bắt buộc)` |
| `status` | `str` | `(bắt buộc)` |
| `language` | `str` | `(bắt buộc)` |
| `answered_count` | `int` | `(bắt buộc)` |
| `min_questions` | `int` | `(bắt buộc)` |
| `max_questions` | `int` | `(bắt buộc)` |
| `available_levels` | `list[str]` | `(bắt buộc)` |
| `question` | `PlacementQuestion &#124; None` | `(bắt buộc)` |
| `result` | `PlacementResult &#124; None` | `(bắt buộc)` |
| `created_at` | `datetime` | `(bắt buộc)` |
| `completed_at` | `datetime &#124; None` | `(bắt buộc)` |
| `confirmed_at` | `datetime &#124; None` | `(bắt buộc)` |
| `assessment_mode` | `str` | `'legacy'` |
| `selected_level` | `str &#124; None` | `None` |
| `items` | `list[PlacementQuestion]` | `Field(default_factory=list)` |
| `ready_to_submit` | `bool` | `False` |
| `is_demo` | `bool` | `False` |
| `expires_at` | `datetime &#124; None` | `None` |
| `server_time` | `datetime &#124; None` | `None` |
| `scoring_version` | `str` | `'legacy-v1'` |
| `estimation_version` | `str` | `'legacy-v1'` |
| `revision` | `int` | `0` |

### C.124. placement.StatusResponse

**Bảng C.124. DTO `StatusResponse`.** Nguồn: [backend/app/api/placement.py:131](../backend/app/api/placement.py#L131). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `has_completed` | `bool` | `(bắt buộc)` |
| `has_confirmed` | `bool` | `Field(description='A completed placement has been confirmed and initial level setup is complete. Starting a retake does not clear this flag.')` |
| `active_attempt_id` | `int &#124; None` | `(bắt buộc)` |
| `has_estimated_level` | `bool` | `False` |
| `has_manual_level` | `bool` | `False` |

### C.125. push.SubscriptionKeys

**Bảng C.125. DTO `SubscriptionKeys`.** Nguồn: [backend/app/api/push.py:16](../backend/app/api/push.py#L16). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `p256dh` | `str` | `Field(min_length=1, max_length=500)` |
| `auth` | `str` | `Field(min_length=1, max_length=500)` |

### C.126. push.SubscribeRequest

**Bảng C.126. DTO `SubscribeRequest`.** Nguồn: [backend/app/api/push.py:21](../backend/app/api/push.py#L21). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `endpoint` | `str` | `Field(min_length=10, max_length=4000)` |
| `keys` | `SubscriptionKeys` | `(bắt buộc)` |

### C.127. push.UnsubscribeRequest

**Bảng C.127. DTO `UnsubscribeRequest`.** Nguồn: [backend/app/api/push.py:26](../backend/app/api/push.py#L26). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `endpoint` | `str` | `Field(min_length=10, max_length=4000)` |

### C.128. reminders.ReminderSettingsUpdate

**Bảng C.128. DTO `ReminderSettingsUpdate`.** Nguồn: [backend/app/api/reminders.py:17](../backend/app/api/reminders.py#L17). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `enabled` | `bool &#124; None` | `None` |
| `timezone` | `str &#124; None` | `None` |
| `reminder_time` | `str &#124; None` | `None` |
| `days_of_week` | `list[int] &#124; None` | `None` |
| `types` | `list[Literal['daily_task', 'streak_risk', 'review_due']] &#124; None` | `None` |
| `quiet_start` | `str &#124; None` | `None` |
| `quiet_end` | `str &#124; None` | `None` |
| `push_enabled` | `bool &#124; None` | `None` |
| `max_per_day` | `int &#124; None` | `Field(default=None, ge=1, le=20)` |
| `snooze_until` | `datetime &#124; None` | `None` |

### C.129. rewards.PurchaseRequest

**Bảng C.129. DTO `PurchaseRequest`.** Nguồn: [backend/app/api/rewards.py:19](../backend/app/api/rewards.py#L19). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `item_type` | `str` | `(bắt buộc)` |
| `item_id` | `str` | `(bắt buộc)` |
| `equip` | `bool` | `True` |

### C.130. rewards.EquipRequest

**Bảng C.130. DTO `EquipRequest`.** Nguồn: [backend/app/api/rewards.py:25](../backend/app/api/rewards.py#L25). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `theme_id` | `str &#124; None` | `None` |
| `background_id` | `str &#124; None` | `None` |

### C.131. rewards.GrantRequest

**Bảng C.131. DTO `GrantRequest`.** Nguồn: [backend/app/api/rewards.py:30](../backend/app/api/rewards.py#L30). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `amount` | `int` | `Field(gt=0)` |

### C.132. voice.ConversationCreate

**Bảng C.132. DTO `ConversationCreate`.** Nguồn: [backend/app/api/voice.py:39](../backend/app/api/voice.py#L39). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `scenario_id` | `str` | `(bắt buộc)` |
| `jlpt_level` | `Literal['N5', 'N4', 'N3']` | `(bắt buộc)` |

### C.133. voice.TurnRequest

**Bảng C.133. DTO `TurnRequest`.** Nguồn: [backend/app/api/voice.py:44](../backend/app/api/voice.py#L44). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `text` | `str` | `Field(min_length=1, max_length=4000)` |
| `transcript_confidence` | `Optional[float]` | `Field(default=None, ge=0, le=1)` |

### C.134. voice.FeedbackIssue

**Bảng C.134. DTO `FeedbackIssue`.** Nguồn: [backend/app/api/voice.py:49](../backend/app/api/voice.py#L49). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `type` | `Literal['grammar', 'vocab', 'politeness']` | `(bắt buộc)` |
| `original` | `str` | `(bắt buộc)` |
| `suggestion` | `str` | `(bắt buộc)` |
| `explanation_vi` | `str` | `(bắt buộc)` |

### C.135. voice.TurnFeedback

**Bảng C.135. DTO `TurnFeedback`.** Nguồn: [backend/app/api/voice.py:56](../backend/app/api/voice.py#L56). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `corrected_sentence` | `str` | `(bắt buộc)` |
| `issues` | `list[FeedbackIssue]` | `(bắt buộc)` |
| `better_phrases` | `list[str]` | `(bắt buộc)` |

### C.136. grammar_lessons.ExampleToken

**Bảng C.136. DTO `ExampleToken`.** Nguồn: [backend/app/services/grammar_lessons.py:8](../backend/app/services/grammar_lessons.py#L8). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `text` | `str` | `Field(min_length=1, max_length=200)` |
| `reading` | `str` | `Field(default='', max_length=200)` |

### C.137. grammar_lessons.LessonExample

**Bảng C.137. DTO `LessonExample`.** Nguồn: [backend/app/services/grammar_lessons.py:14](../backend/app/services/grammar_lessons.py#L14). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `ja` | `str` | `Field(min_length=1, max_length=2000)` |
| `vi` | `str` | `Field(default='', max_length=2000)` |
| `en` | `str` | `Field(default='', max_length=2000)` |
| `romaji` | `str` | `Field(default='', max_length=4000)` |
| `tokens` | `list[ExampleToken]` | `Field(default_factory=list, max_length=200)` |

### C.138. grammar_lessons.LessonInput

**Bảng C.138. DTO `LessonInput`.** Nguồn: [backend/app/services/grammar_lessons.py:34](../backend/app/services/grammar_lessons.py#L34). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `source_key` | `str` | `Field(min_length=1, max_length=160, pattern='^[A-Za-z0-9_.-]+$')` |
| `grammar_rule_id` | `int` | `Field(gt=0)` |
| `jlpt_level` | `Literal['N5', 'N4', 'N3', 'N2', 'N1']` | `(bắt buộc)` |
| `sort_order` | `int` | `Field(ge=0, le=1000000)` |
| `formation` | `str` | `Field(min_length=1, max_length=4000)` |
| `meaning` | `str` | `Field(min_length=1, max_length=4000)` |
| `usage_notes` | `str` | `Field(default='', max_length=10000)` |
| `examples` | `list[LessonExample]` | `Field(default_factory=list, max_length=50)` |
| `common_errors` | `list[str]` | `Field(default_factory=list, max_length=50)` |
| `comparisons` | `list[str]` | `Field(default_factory=list, max_length=50)` |

### C.139. grammar_practice_service.GeneratedQuestion

**Bảng C.139. DTO `GeneratedQuestion`.** Nguồn: [backend/app/services/grammar_practice_service.py:88](../backend/app/services/grammar_practice_service.py#L88). Kế thừa: `BaseModel`.

| Trường | Kiểu | Bắt buộc / mặc định / giới hạn khai báo |
|---|---|---|
| `jlpt_level` | `str` | `(bắt buộc)` |
| `question_type` | `str` | `(bắt buộc)` |
| `prompt` | `str` | `Field(min_length=1)` |
| `payload` | `Dict[str, Any]` | `Field(default_factory=dict)` |
| `correct_answer` | `Any` | `(bắt buộc)` |
| `accepted_answers` | `Optional[List[str]]` | `None` |
| `explanation_vi` | `str` | `Field(min_length=1)` |
| `examples` | `List[Dict[str, str]]` | `Field(default_factory=list)` |

## Phụ lục D. Route giao diện

**Bảng D.1. Route web.** Nguồn: [frontend/src/App.tsx](../frontend/src/App.tsx). Navigate là chuyển hướng; quyền đăng nhập kiểm tra tại cây ứng dụng.

| Đường dẫn | Thành phần / điều hướng |
|---|---|
| `/login` | `<Login />` |
| `*` | `<Navigate to="/login" replace />` |
| `/placement` | `<Placement />` |
| `/` | `<Navigate to="/chat" replace />` |
| `/chat` | `<Chat />` |
| `/chat/:conversationId` | `<Chat />` |
| `/grammar` | `<Grammar />` |
| `/grammar/practice` | `<GrammarPractice />` |
| `/grammar/lessons` | `<GrammarLessons />` |
| `/grammar/lessons/:lessonId` | `<GrammarLessons />` |
| `/library` | `<Library />` |
| `/games` | `<GameHub />` |
| `/games/kanji` | `<Navigate to="/kanji?mode=study" replace />` |
| `/games/:gameId` | `<Suspense fallback={<LoadingSpinner />}><MiniGame /></Suspense>` |
| `/quiz` | `<Quiz />` |
| `/quiz/manual` | `<QuizManual />` |
| `/quiz/upload` | `<QuizUpload />` |
| `/quiz/play` | `<QuizPlay />` |
| `/flashcard` | `<Flashcard />` |
| `/flashcard/manual` | `<FlashcardManual />` |
| `/flashcard/play` | `<FlashcardPlay />` |
| `/flashcard/learn` | `<FlashcardPage view="learn" />` |
| `/flashcard/test` | `<FlashcardPage view="test" />` |
| `/flashcard/stats` | `<FlashcardPage view="stats" />` |
| `/flashcard/:deckId` | `<FlashcardPage view="detail" />` |
| `/kanji` | `<Kanji />` |
| `/profile` | `<Profile />` |
| `/analytics` | `<Analytics />` |
| `/settings` | `<Settings />` |
| `/shop` | `<ThemeShop />` |
| `/daily` | `<DailyChallenge />` |
| `/settings/reminders` | `<RemindersSettings />` |
| `/listening` | `<ListeningLessons />` |
| `/listening/:id` | `<ListeningPlayer />` |
| `/interview` | `<InternshipRoleplay />` |
| `/internship` | `<Navigate to="/interview" replace />` |
| `*` | `<Navigate to="/chat" replace />` |

**Bảng D.2. Tệp route Expo.** Nguồn: mobile/app. _layout tổ chức cây route; nhóm (tabs)/(auth) không phải segment URL thông thường.

| Tệp | Màn hình/xử lý |
|---|---|
| [mobile/app/(auth)/_layout.tsx](../mobile/app/(auth)/_layout.tsx) | Layout/provider/redirect hoặc thành phần trực tiếp; xem nguồn |
| [mobile/app/(auth)/login.tsx](../mobile/app/(auth)/login.tsx) | ../../src/screens/AuthScreen |
| [mobile/app/(auth)/register.tsx](../mobile/app/(auth)/register.tsx) | ../../src/screens/AuthScreen |
| [mobile/app/(tabs)/_layout.tsx](../mobile/app/(tabs)/_layout.tsx) | Layout/provider/redirect hoặc thành phần trực tiếp; xem nguồn |
| [mobile/app/(tabs)/chat.tsx](../mobile/app/(tabs)/chat.tsx) | ../../src/screens/ChatListScreen |
| [mobile/app/(tabs)/daily.tsx](../mobile/app/(tabs)/daily.tsx) | ../../src/screens/DailyScreen |
| [mobile/app/(tabs)/library.tsx](../mobile/app/(tabs)/library.tsx) | ../../src/screens/LibraryScreen |
| [mobile/app/(tabs)/personal/_layout.tsx](../mobile/app/(tabs)/personal/_layout.tsx) | Layout/provider/redirect hoặc thành phần trực tiếp; xem nguồn |
| [mobile/app/(tabs)/personal/index.tsx](../mobile/app/(tabs)/personal/index.tsx) | ../../../src/screens/ProfileScreen |
| [mobile/app/(tabs)/personal/settings.tsx](../mobile/app/(tabs)/personal/settings.tsx) | ../../../src/screens/SettingsScreen |
| [mobile/app/(tabs)/practice.tsx](../mobile/app/(tabs)/practice.tsx) | ../../src/screens/PracticeScreen |
| [mobile/app/+not-found.tsx](../mobile/app/+not-found.tsx) | Layout/provider/redirect hoặc thành phần trực tiếp; xem nguồn |
| [mobile/app/_layout.tsx](../mobile/app/_layout.tsx) | ../src/screens/AuthScreen, ../src/features/reminders/NotificationProvider, ../src/features/reminders/LocalReminderProvider |
| [mobile/app/chat-folders.tsx](../mobile/app/chat-folders.tsx) | ../src/screens/ChatFoldersScreen |
| [mobile/app/conversation/[id].tsx](../mobile/app/conversation/[id].tsx) | ../../src/screens/ConversationScreen |
| [mobile/app/daily-exercise.tsx](../mobile/app/daily-exercise.tsx) | ../src/screens/DailyExerciseScreen |
| [mobile/app/export-data.tsx](../mobile/app/export-data.tsx) | ../src/screens/ExportScreen |
| [mobile/app/games/[game].tsx](../mobile/app/games/[game].tsx) | ../../src/screens/MiniGameScreen |
| [mobile/app/games/index.tsx](../mobile/app/games/index.tsx) | ../../src/screens/MiniGamesScreen |
| [mobile/app/grammar-lesson/[id].tsx](../mobile/app/grammar-lesson/[id].tsx) | ../../src/screens/GrammarLessonScreen |
| [mobile/app/grammar-progress.tsx](../mobile/app/grammar-progress.tsx) | ../src/screens/GrammarProgressScreen |
| [mobile/app/grammar.tsx](../mobile/app/grammar.tsx) | ../src/screens/GrammarScreen |
| [mobile/app/index.tsx](../mobile/app/index.tsx) | ../src/features/placement/resume |
| [mobile/app/kanji/[character].tsx](../mobile/app/kanji/[character].tsx) | ../../src/screens/KanjiDetailScreen |
| [mobile/app/kanji-quiz.tsx](../mobile/app/kanji-quiz.tsx) | ../src/screens/KanjiQuizScreen |
| [mobile/app/kanji-write.tsx](../mobile/app/kanji-write.tsx) | ../src/screens/KanjiWritingScreen |
| [mobile/app/kanji.tsx](../mobile/app/kanji.tsx) | ../src/screens/KanjiScreen |
| [mobile/app/learning.tsx](../mobile/app/learning.tsx) | ../src/screens/LearningScreen |
| [mobile/app/library-document/[id].tsx](../mobile/app/library-document/[id].tsx) | ../../src/screens/LibraryDetailScreen |
| [mobile/app/library-editor.tsx](../mobile/app/library-editor.tsx) | ../src/screens/LibraryEditorScreen |
| [mobile/app/listening/[id].tsx](../mobile/app/listening/[id].tsx) | ../../src/screens/ListeningLessonScreen |
| [mobile/app/listening-editor.tsx](../mobile/app/listening-editor.tsx) | ../src/screens/ListeningEditorScreen |
| [mobile/app/listening.tsx](../mobile/app/listening.tsx) | ../src/screens/ListeningScreen |
| [mobile/app/notifications.tsx](../mobile/app/notifications.tsx) | ../src/screens/NotificationsScreen |
| [mobile/app/placement.tsx](../mobile/app/placement.tsx) | ../src/screens/PlacementScreen |
| [mobile/app/reminder-settings.tsx](../mobile/app/reminder-settings.tsx) | ../src/screens/ReminderSettingsScreen |
| [mobile/app/study/editor.tsx](../mobile/app/study/editor.tsx) | ../../src/screens/study/StudyEditorScreen, ../../src/screens/study/CloudFlashcardsScreen |
| [mobile/app/study/flashcard-detail.tsx](../mobile/app/study/flashcard-detail.tsx) | ../../src/screens/study/CloudFlashcardsScreen |
| [mobile/app/study/flashcard-editor.tsx](../mobile/app/study/flashcard-editor.tsx) | ../../src/screens/study/CloudFlashcardsScreen |
| [mobile/app/study/flashcard-learn.tsx](../mobile/app/study/flashcard-learn.tsx) | ../../src/screens/study/CloudFlashcardsScreen |
| [mobile/app/study/flashcard-play.tsx](../mobile/app/study/flashcard-play.tsx) | ../../src/screens/study/CloudFlashcardsScreen |
| [mobile/app/study/flashcard-stats.tsx](../mobile/app/study/flashcard-stats.tsx) | ../../src/screens/study/CloudFlashcardsScreen |
| [mobile/app/study/flashcard-test.tsx](../mobile/app/study/flashcard-test.tsx) | ../../src/screens/study/CloudFlashcardsScreen |
| [mobile/app/study/flashcard.tsx](../mobile/app/study/flashcard.tsx) | ../../src/screens/study/CloudFlashcardsScreen |
| [mobile/app/study/import.tsx](../mobile/app/study/import.tsx) | ../../src/screens/study/StudyImportScreen, ../../src/screens/study/CloudFlashcardsScreen |
| [mobile/app/study/index.tsx](../mobile/app/study/index.tsx) | ../../src/screens/study/StudyHubScreen |
| [mobile/app/study/quiz-play.tsx](../mobile/app/study/quiz-play.tsx) | ../../src/screens/study/QuizPlayScreen |
| [mobile/app/study/quiz.tsx](../mobile/app/study/quiz.tsx) | ../../src/screens/study/StudyLibraryScreen |
| [mobile/app/theme-shop.tsx](../mobile/app/theme-shop.tsx) | ../src/screens/ThemeShopScreen |
| [mobile/app/voice.tsx](../mobile/app/voice.tsx) | ../src/screens/VoiceScreen |
