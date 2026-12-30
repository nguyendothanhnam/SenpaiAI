# Luồng test các chức năng — nhánh `mobile` (v0.3.0)

Tài liệu này gom toàn bộ cách kiểm tra app SenpaiAI Mobile thành một luồng duy nhất: **A. Tĩnh → B. Backend tự động → C. Thủ công trên thiết bị → D. Nghiệm thu**. Chạy theo thứ tự; bước sau chỉ có ý nghĩa khi bước trước đạt.

## 0. Tình trạng đã đo trước khi viết luồng này

Chạy trên bản clone nhánh `mobile` (commit `6b11a79431`, Node 22):

| Hạng mục | Kết quả |
|---|---|
| `npm test` | 175/175 test đạt |
| `npm run lint` | Đạt, không cảnh báo |
| `npm run i18n:check` | Đạt (vi/en khớp, không còn nhãn JSX cứng) |
| `npm run typecheck` | **1 lỗi**: `src/components/KanjiDrawingCanvas.tsx(45)` — `touchAction` không có trong kiểu `ViewStyle` (TS2353). Vì `npm run check` chạy typecheck đầu tiên nên lệnh này hiện **chưa đạt**; nên sửa trước khi nộp (ví dụ tách `touchAction` ra object style riêng ép kiểu cho nền web) |
| Các smoke test gọi backend | **Chưa chạy** (không có backend/PostgreSQL/Ollama trong môi trường soạn tài liệu) |
| Kiểm tra thủ công trên Android/iPhone | **Chưa thực hiện** — README và `DEMO_CHECKLIST.md` cũng ghi các ô này còn trống |

## 1. Chuẩn bị

1. Backend chạy ở `0.0.0.0:8000`, PostgreSQL đã lên trước backend; nếu cần AI thì Ollama đã bật và có model.
2. `mobile/.env`: `EXPO_PUBLIC_API_URL=http://IP_LAPTOP:8000/api` (máy thật dùng IP LAN, emulator Android dùng `10.0.2.2`).
3. Điện thoại mở được `http://IP_LAPTOP:8000/health` và thấy `healthy`.
4. `cd mobile && npm ci`
5. Dùng **tài khoản thử mới** cho mọi bước thủ công; không dùng tài khoản thật cần giữ.

## Giai đoạn A — Kiểm tra tĩnh (không cần backend)

| Lệnh | Kiểm tra |
|---|---|
| `npm run typecheck` | Kiểu TypeScript + sinh route Expo Router |
| `npm run lint` | ESLint, 0 cảnh báo |
| `npm test` | 175 test: session, daily, placement, reminders, shop, study, minigames, kanji, library… |
| `npm run i18n:check` | Bản dịch vi/en và nhãn UI |
| `npm run export:check` | (tùy chọn, chậm) Xuất bundle Android/iOS/web để bắt lỗi import |

## Giai đoạn B — Backend tự động

Một lệnh chạy hết, theo thứ tự, tự bỏ qua phần backend nếu `/health` không phản hồi:

```bash
node --env-file-if-exists=.env scripts/run-test-flow.mjs            # không gọi AI
node --env-file-if-exists=.env scripts/run-test-flow.mjs --ai       # thêm phân tích/sinh câu hỏi bằng AI
node --env-file-if-exists=.env scripts/run-test-flow.mjs --skip-static
node --env-file-if-exists=.env scripts/run-test-flow.mjs --only=auth,extra
```

Kết quả in bảng PASS/FAIL/BLOCKED/SKIP và ghi báo cáo vào `test-reports/flow-<thời điểm>.md`. Script không tự bật, đổi hay khởi động lại backend/Ollama; mọi smoke chỉ tạo và xóa tài khoản dùng một lần của chính lượt chạy.

| Bước | Script | Phủ |
|---|---|---|
| health | `check-backend.mjs` | `/health` |
| audit | `audit-backend.mjs` | Đối chiếu mã nguồn web/mobile/backend và OpenAPI live cho các route `grammar-practice` (chỉ phần ngữ pháp) |
| auth | `smoke-api.mjs` | Đăng ký, JWT, hồ sơ, đổi ngôn ngữ, điểm/chuỗi, nhiệm vụ hôm nay, JWT sai → 401 |
| phase1 | `smoke-phase1.mjs` | Làm trọn Hằng ngày (trùng → 409), hoàn thành + thưởng, Thư viện, lấy nội dung URL |
| phase2 | `smoke-phase2.mjs` | Ngữ pháp 4 dạng, chống trả lời trùng, kết thúc idempotent; Chat gửi/tìm/ghim/thư mục/xóa; `--ai` thêm AI |
| phase3 | `smoke-phase3.mjs` | Kanji theo cấp, quiz 3 dạng, hồ sơ, theme, xuất JSON, reset, xóa tài khoản |
| placement | `smoke-placement.mjs` | Toàn bộ luồng kiểm tra trình độ, không lộ đáp án |
| import | `smoke-study-import.mjs` | Nhập Excel quiz/flashcard hợp lệ và lỗi |
| **extra** (mới) | `smoke-extra.mjs` | Auth âm tính; nhắc học + thông báo; Thư viện CRUD + cách ly dữ liệu 2 tài khoản; Flashcard đám mây (CRUD, review idempotent, cách ly); cửa hàng mua thiếu điểm; kanji model/nhận dạng |

Dòng `WARN` trong `smoke-extra` là bước phụ thuộc ChromaDB/model PyTorch (tìm kiếm ngữ nghĩa, nhận dạng chữ viết): không làm hỏng lượt chạy nhưng phải xem lý do trước khi demo.

**Chưa có smoke tự động** (chỉ kiểm tra thủ công ở Giai đoạn C): assessment Học/Kiểm tra của Flashcard, xem trước nhập văn bản flashcard, minigame (chỉ có unit test engine), nhận dạng kanji với nét vẽ thật, thông báo cục bộ trên máy.

## Giai đoạn C — Thủ công trên thiết bị

Chạy **cả Android và iPhone** (cột ☐ ☐), theo thứ tự C1 → C14 bằng một tài khoản thử. Ghi lỗi theo ID của dòng (ví dụ `C3.8`).

Android: APK development hoặc preview. iPhone: cần Expo Go SDK 58 tương thích (bản App Store dừng ở SDK 54), xem `DEMO_CHECKLIST.md`; nếu chưa có, ghi rõ "chưa kiểm thử iPhone", không đánh dấu thay bằng kết quả export bundle.

### C1. Khởi động và kết nối

| ID | Thao tác | Kết quả mong đợi | Android | iPhone |
|---|---|---|:-:|:-:|
| C1.1 | Mở app khi backend đang chạy, chưa đăng nhập | Hiện màn đăng nhập, không crash; logo/theme hiển thị đúng | ☐ | ☐ |
| C1.2 | Tắt backend rồi mở app | Có thông báo mất kết nối (ConnectivityPanel), nút thử lại; không treo vô hạn | ☐ | ☐ |
| C1.3 | Bật lại backend, bấm thử lại | Tự phục hồi, tải lại dữ liệu, không gửi lại thao tác ghi một cách mù quáng | ☐ | ☐ |
| C1.4 | Mở một đường dẫn không tồn tại | Hiện trang `+not-found` có nút quay về | ☐ | ☐ |

### C2. Tài khoản và ngôn ngữ

| ID | Thao tác | Kết quả mong đợi | Android | iPhone |
|---|---|---|:-:|:-:|
| C2.1 | Đăng ký với email sai định dạng, mật khẩu xác nhận không khớp | Báo lỗi ngay tại ô nhập, không gọi API | ☐ | ☐ |
| C2.2 | Đăng ký tài khoản thử hợp lệ | Tạo thành công, tự đăng nhập; nếu bước đăng nhập lỗi thì không cho đăng ký lại cùng email | ☐ | ☐ |
| C2.3 | Đăng ký lại cùng email/username | Báo lỗi trùng bằng đúng ngôn ngữ giao diện | ☐ | ☐ |
| C2.4 | Đăng nhập sai mật khẩu | Báo sai thông tin, không lộ tài khoản có tồn tại hay không | ☐ | ☐ |
| C2.5 | Đóng hẳn app rồi mở lại | Vẫn đăng nhập (token trong SecureStore), vào thẳng tab chính | ☐ | ☐ |
| C2.6 | Đổi vi ↔ en ở màn đăng nhập và ở Cài đặt | Toàn bộ nhãn đổi theo; mở lại app giữ lựa chọn; ngôn ngữ được lưu lên hồ sơ | ☐ | ☐ |
| C2.7 | Đăng xuất rồi đăng nhập lại | Cache của phiên cũ bị xóa; không thấy dữ liệu người khác | ☐ | ☐ |

### C3. Kiểm tra trình độ JLPT đầu vào

| ID | Thao tác | Kết quả mong đợi | Android | iPhone |
|---|---|---|:-:|:-:|
| C3.1 | Sau khi đăng ký, xem lời mời kiểm tra trình độ rồi chọn Bỏ qua | Vào app bình thường; lối vào vẫn có trong Cá nhân | ☐ | ☐ |
| C3.2 | Thử sửa "cấp hiện tại" ở Hồ sơ khi chưa làm placement | Bị chặn (server trả `jlpt_level_requires_placement`), có thông báo dễ hiểu | ☐ | ☐ |
| C3.3 | Mở Kiểm tra trình độ, xem giới thiệu và tình trạng ngân hàng năm kỹ năng | Hiện cấp có đủ dữ liệu, thời lượng 30 phút, kỹ năng thiếu (nếu có) | ☐ | ☐ |
| C3.4 | Bắt đầu chế độ adaptive, trả lời vài câu gồm câu đọc đoạn văn và câu nghe | Từng câu hiện đúng; audio tải có Bearer, phát được, tự xóa cache khi rời câu | ☐ | ☐ |
| C3.5 | Thoát giữa chừng rồi vào lại | Tiếp tục đúng câu đang làm, đồng hồ theo server (không theo giờ máy) | ☐ | ☐ |
| C3.6 | Đổi giờ hệ thống của điện thoại rồi quay lại | Thời gian còn lại không đổi theo giờ máy | ☐ | ☐ |
| C3.7 | Bắt đầu phiên mới khi đang có phiên cũ | Hỏi xác nhận thay thế; chỉ khi đồng ý mới đóng phiên cũ, lịch sử vẫn giữ | ☐ | ☐ |
| C3.8 | Nộp bài và xem kết quả | Có cấp ước lượng, điểm theo kỹ năng; không lộ đáp án/khóa chấm ở bất kỳ màn nào | ☐ | ☐ |
| C3.9 | Xác nhận kết quả làm trình độ hiện tại | Hồ sơ cập nhật cấp mới ngay; sửa cấp thủ công nay được phép | ☐ | ☐ |
| C3.10 | Xem lịch sử các lần làm | Tối đa 20 bản ghi, cuộn mượt | ☐ | ☐ |
| C3.11 | Chế độ confirmation với một cấp được chọn | Chỉ gửi selected_level ở chế độ này, kết quả hợp lý | ☐ | ☐ |

### C4. Hằng ngày (Daily)

| ID | Thao tác | Kết quả mong đợi | Android | iPhone |
|---|---|---|:-:|:-:|
| C4.1 | Mở tab Hằng ngày lần đầu trong ngày | Hiện ngày theo server, điểm, chuỗi, lịch, nút Bắt đầu | ☐ | ☐ |
| C4.2 | Làm lần lượt mọi dạng câu: trắc nghiệm, đúng/sai, sắp xếp, chia động từ, flashcard | Mỗi dạng có điều khiển đúng; sau khi nộp có feedback + giải thích từ server | ☐ | ☐ |
| C4.3 | Thoát giữa chừng rồi quay lại | Tiếp tục đúng câu chưa làm, câu đã làm không làm lại được | ☐ | ☐ |
| C4.4 | Ngắt mạng ở giữa một câu rồi gửi | Báo lỗi mạng, giữ câu hiện tại, không đánh dấu đã trả lời | ☐ | ☐ |
| C4.5 | Hoàn thành toàn bộ | Nhận điểm gồm cơ bản/đúng/hoàn hảo/chuỗi từ server; Hồ sơ cập nhật điểm và chuỗi | ☐ | ☐ |
| C4.6 | Quay lại tab Hằng ngày sau khi hoàn thành | Hiện trạng thái đã hoàn thành, không cho nhận thưởng lần hai | ☐ | ☐ |

### C5. Thư viện

| ID | Thao tác | Kết quả mong đợi | Android | iPhone |
|---|---|---|:-:|:-:|
| C5.1 | Mở tab Thư viện | Có danh sách, thống kê, bộ lọc loại/cấp/phạm vi (tất cả, của tôi, hệ thống) | ☐ | ☐ |
| C5.2 | Tìm kiếm một từ tiếng Nhật và một từ tiếng Việt | Có kết quả liên quan; từ khóa rỗng trả lại danh sách thường | ☐ | ☐ |
| C5.3 | Cuộn xuống cuối, kéo làm mới | Tải thêm không trùng; làm mới cập nhật | ☐ | ☐ |
| C5.4 | Mở tài liệu hệ thống | Chọn/sao chép được văn bản; không có nút sửa/xóa | ☐ | ☐ |
| C5.5 | Tạo tài liệu mới bằng nhập tay | Lưu thành công, xuất hiện ở phạm vi "của tôi", có quyền sửa/xóa | ☐ | ☐ |
| C5.6 | Tạo tài liệu từ URL, xem trước nội dung | Lấy được tiêu đề/nội dung; có thể chỉnh trước khi lưu | ☐ | ☐ |
| C5.7 | Đang soạn dở rồi bấm Back | Hỏi xác nhận để không mất dữ liệu chưa lưu | ☐ | ☐ |
| C5.8 | Sửa rồi xóa tài liệu của mình | Sửa thành công; xóa có xác nhận, biến mất khỏi danh sách | ☐ | ☐ |
| C5.9 | Đăng nhập tài khoản thứ hai | Không thấy tài liệu riêng của tài khoản đầu tiên | ☐ | ☐ |

### C6. Ngữ pháp

| ID | Thao tác | Kết quả mong đợi | Android | iPhone |
|---|---|---|:-:|:-:|
| C6.1 | Mở Luyện tập → Ngữ pháp, phân tích một câu tiếng Nhật | Trả về cấp JLPT và các mẫu ngữ pháp (cần Ollama/AI) | ☐ | ☐ |
| C6.2 | Thiết lập bài luyện: chọn cấp N5, loại câu, số câu, chế độ ngân hàng | Tạo phiên thành công, câu hỏi không chứa đáp án đúng trong payload | ☐ | ☐ |
| C6.3 | Làm từng dạng: điền chỗ trống, sắp xếp, đúng/sai, chia động từ | Mỗi câu có feedback và giải thích tiếng Việt; gửi lại cùng câu bị từ chối | ☐ | ☐ |
| C6.4 | Kết thúc phiên và xem kết quả | Tổng/đúng/sai khớp; gọi kết thúc lần hai trả cùng kết quả | ☐ | ☐ |
| C6.5 | Làm lại các câu sai | Chỉ gồm các câu đã sai | ☐ | ☐ |
| C6.6 | Chọn chế độ AI/mixed khi Ollama tắt | Thông báo lỗi đúng ngôn ngữ, tự chuyển về ngân hàng, giữ phiên hợp lệ | ☐ | ☐ |
| C6.7 | Mở Tiến độ ngữ pháp | Độ chính xác theo cấp, mẫu yếu, hoạt động 7 ngày | ☐ | ☐ |

### C7. Kanji

| ID | Thao tác | Kết quả mong đợi | Android | iPhone |
|---|---|---|:-:|:-:|
| C7.1 | Mở Kanji, chọn cấp N5/N4/N3 | Chỉ cấp có dữ liệu; danh sách phân trang, chữ lớn, nghĩa Việt, số nét | ☐ | ☐ |
| C7.2 | Tìm theo chữ, theo nghĩa, theo âm đọc | Kết quả đúng, không trùng giữa các trang | ☐ | ☐ |
| C7.3 | Mở chi tiết một chữ | Nghĩa, On/Kun, ví dụ; thứ tự nét vector phát lại ở 0.5×, 1×, 2× | ☐ | ☐ |
| C7.4 | Mở chữ không có dữ liệu nét hoặc ngắt mạng khi tải nét | Hiện "chưa hỗ trợ" hoặc nút Thử lại, không crash | ☐ | ☐ |
| C7.5 | Làm Quiz Kanji ba dạng (nghĩa, đọc, chữ), 5/10/20 câu | Đúng/sai/kết quả hợp lý; thoát có xác nhận | ☐ | ☐ |
| C7.6 | Mở Luyện viết, vẽ một chữ N5 đúng nét | Nhận dạng trả về chữ đúng ở top đầu kèm độ tin cậy | ☐ | ☐ |
| C7.7 | Vẽ chữ N4/N3, vẽ nguệch ngoạc, để trống canvas | N4/N3: kết quả hợp lý hoặc cảnh báo độ tin cậy thấp; nguệch ngoạc/trống: không crash, có thông báo | ☐ | ☐ |
| C7.8 | Vẽ khi cuộn trang, xoay màn hình, đổi cỡ chữ hệ thống | Nét vẽ không bị lệch; trang không cuộn khi đang vẽ | ☐ | ☐ |

### C8. Quiz, Flashcard và nhập Excel

| ID | Thao tác | Kết quả mong đợi | Android | iPhone |
|---|---|---|:-:|:-:|
| C8.1 | Tạo bộ quiz thủ công rồi làm bài | Lưu cục bộ theo tài khoản; kết quả đúng; không cộng điểm server | ☐ | ☐ |
| C8.2 | Nhập quiz từ `docs/samples/study/quiz-valid.xlsx` | Xem trước đúng 2 câu, lưu được | ☐ | ☐ |
| C8.3 | Nhập `quiz-invalid-rows.xlsx`, `quiz-missing-columns.xlsx` | Báo lỗi theo dòng ("Row 2:", "Row 3:") / thiếu cột bắt buộc, không lưu | ☐ | ☐ |
| C8.4 | Nhập `flashcard-valid.xlsx` | Xem trước đúng 2 thẻ | ☐ | ☐ |
| C8.5 | Chọn tệp quá lớn hoặc sai định dạng | Bị từ chối trước khi gửi, có thông báo rõ | ☐ | ☐ |
| C8.6 | Huỷ giữa lúc đang nhập tệp | Yêu cầu bị hủy, không treo; hết thời gian chờ báo lỗi | ☐ | ☐ |
| C8.7 | Flashcard đám mây: tạo bộ, thêm thẻ, gắn sao, nhân bản, xóa | Mọi thao tác phản ánh đúng ở danh sách; xóa có xác nhận | ☐ | ☐ |
| C8.8 | Học bằng lật thẻ, thoát giữa chừng rồi tiếp tục | Tiến độ lưu theo thẻ; thống kê (mới/đang học/thành thạo) cập nhật | ☐ | ☐ |
| C8.9 | Học và Kiểm tra (assessment) với nhiều dạng câu | Chấm đúng, lưu lịch sử phiên; bỏ dở thì phiên bị hủy | ☐ | ☐ |
| C8.10 | Đăng nhập tài khoản thứ hai | Không thấy bộ thẻ của tài khoản đầu | ☐ | ☐ |

### C9. Minigame

| ID | Thao tác | Kết quả mong đợi | Android | iPhone |
|---|---|---|:-:|:-:|
| C9.1 | Luyện tập → Trò chơi, mở từng trò (Kanji rơi, Shiritori, Mật mã Kana, Chuỗi nhớ Kana và các trò đợt 2) | Hiện hướng dẫn, chọn cấp/độ khó; chỉ cấp đủ dữ liệu được chọn | ☐ | ☐ |
| C9.2 | Chơi trọn một ván mỗi trò | Điểm, kết quả cuối, điểm cao nhất lưu theo tài khoản | ☐ | ☐ |
| C9.3 | Chuyển app xuống nền giữa ván, rồi quay lại | Ván tạm dừng, phải bấm Tiếp tục mới chạy | ☐ | ☐ |
| C9.4 | Bấm Back (Android) / vuốt (iPhone) khi đang chơi | Android: tạm dừng + hỏi xác nhận; iPhone: vuốt bị khóa, dùng nút Back | ☐ | ☐ |
| C9.5 | Bật Reduce Motion của hệ điều hành | Kanji đứng yên có đếm ngược; luật và điểm không đổi | ☐ | ☐ |
| C9.6 | Ngắt mạng trước khi mở ván | Báo cần tải dữ liệu, không chơi bằng dữ liệu thiếu | ☐ | ☐ |
| C9.7 | Đăng nhập tài khoản khác | Điểm cao nhất tách riêng từng tài khoản | ☐ | ☐ |

### C10. Trò chuyện (AI)

| ID | Thao tác | Kết quả mong đợi | Android | iPhone |
|---|---|---|:-:|:-:|
| C10.1 | Mở tab Trò chuyện, tạo hội thoại mới, gửi lời chào "こんにちは" | Có trả lời, hội thoại xuất hiện trong danh sách | ☐ | ☐ |
| C10.2 | Gửi câu hỏi ngữ pháp/từ điển (cần Ollama) | Có thẻ phân tích/nguồn; khi AI lỗi có thông báo, không mất tin nhắn | ☐ | ☐ |
| C10.3 | Bấm gửi hai lần liên tiếp | Chống gửi lặp, chỉ một tin được gửi | ☐ | ☐ |
| C10.4 | Cuộn lên để tải tin cũ | Tải đúng thứ tự, không trùng | ☐ | ☐ |
| C10.5 | Đổi tên, ghim, tìm kiếm theo tiêu đề và nội dung | Kết quả đúng; ghim lên đầu | ☐ | ☐ |
| C10.6 | Tạo thư mục, chuyển hội thoại vào thư mục, đổi tên thư mục | Hội thoại hiện đúng thư mục | ☐ | ☐ |
| C10.7 | Xóa thư mục giữ hội thoại; xóa thư mục kèm hội thoại | Trường hợp 1 hội thoại còn; trường hợp 2 có xác nhận bổ sung và hội thoại mất | ☐ | ☐ |
| C10.8 | Nhấn giữ hội thoại → xóa | Có xác nhận, biến mất khỏi danh sách | ☐ | ☐ |

### C11. Nhắc học và thông báo

| ID | Thao tác | Kết quả mong đợi | Android | iPhone |
|---|---|---|:-:|:-:|
| C11.1 | Mở Cài đặt nhắc học, bật nhắc, chọn giờ, ngày trong tuần, loại nhắc, giờ yên lặng, tối đa mỗi ngày | Lưu lên server; mở lại vẫn đúng | ☐ | ☐ |
| C11.2 | Cấp quyền thông báo khi hệ điều hành hỏi | Trạng thái quyền hiển thị đúng (LocalReminderStatus) | ☐ | ☐ |
| C11.3 | Từ chối quyền thông báo | Có hướng dẫn mở cài đặt hệ thống, app không crash | ☐ | ☐ |
| C11.4 | Đặt giờ nhắc vài phút sau rồi đóng app | Thông báo cục bộ đến đúng giờ, bấm vào mở đúng màn hình | ☐ | ☐ |
| C11.5 | Hoàn thành bài Hằng ngày trong ngày | Nhắc "chuỗi sắp mất" của hôm nay bị hủy | ☐ | ☐ |
| C11.6 | Đăng xuất | Mọi thông báo cục bộ của tài khoản bị xóa | ☐ | ☐ |
| C11.7 | Mở chuông thông báo trong app | Danh sách, số chưa đọc đúng; đánh dấu đã đọc từng cái/tất cả; xóa một thông báo | ☐ | ☐ |
| C11.8 | Dùng giờ gợi ý | Hiện giờ gợi ý hoặc thông báo chưa đủ dữ liệu | ☐ | ☐ |

### C12. Cửa hàng giao diện

| ID | Thao tác | Kết quả mong đợi | Android | iPhone |
|---|---|---|:-:|:-:|
| C12.1 | Mở Cửa hàng với tài khoản mới | Classic đang dùng; các theme khác khóa, có giá, số dư; preview sáng/tối | ☐ | ☐ |
| C12.2 | Thử mua khi không đủ điểm | Bị từ chối, số dư không đổi | ☐ | ☐ |
| C12.3 | Kiếm điểm từ Hằng ngày (hoặc backend bật `enable_dev_rewards` thì cấp điểm thử), mua một theme | Có xác nhận mua; trừ đúng giá; áp dụng ngay; đồng bộ lên tài khoản | ☐ | ☐ |
| C12.4 | Đăng xuất, đăng nhập lại; hoặc đăng nhập tài khoản khác | Theme đang dùng đúng theo tài khoản; chưa sở hữu thì không chọn được | ☐ | ☐ |
| C12.5 | Chuyển sáng/tối/theo hệ thống ở từng theme | Mọi chữ đọc rõ, nền WebP không vỡ, mascot vẫn hiện | ☐ | ☐ |

### C13. Hồ sơ, xuất dữ liệu, reset, xóa tài khoản

| ID | Thao tác | Kết quả mong đợi | Android | iPhone |
|---|---|---|:-:|:-:|
| C13.1 | Sửa username, mục tiêu JLPT, mục tiêu học khác rồi mở lại | Dữ liệu lưu ở server; username trùng báo lỗi | ☐ | ☐ |
| C13.2 | Xem điểm, chuỗi, lịch 30 ngày | Khớp với kết quả Hằng ngày | ☐ | ☐ |
| C13.3 | Xuất dữ liệu JSON, chọn/copy từng phần, Share | Đúng dữ liệu của tài khoản đang dùng | ☐ | ☐ |
| C13.4 | Reset tiến độ: gõ sai rồi gõ đúng từ xác nhận; thử Hủy | Sai/Hủy giữ nguyên; đúng thì xóa chat, phiên ngữ pháp; giữ điểm, nhiệm vụ, thư mục | ☐ | ☐ |
| C13.5 | Xóa tài khoản thử, gõ xác nhận | Xóa thành công, về màn đăng nhập; đăng nhập lại bằng tài khoản đó thất bại; không còn cache | ☐ | ☐ |

### C14. Mạng, vòng đời và hiển thị thiết bị

| ID | Thao tác | Kết quả mong đợi | Android | iPhone |
|---|---|---|:-:|:-:|
| C14.1 | Tắt/bật Wi-Fi khi đang ở từng tab chính | Skeleton/rỗng/lỗi đều hợp lý; tự tải lại sau khi có mạng | ☐ | ☐ |
| C14.2 | Để token hết hạn (hoặc dùng token sai) rồi thao tác | Quay về đăng nhập, không lặp vô hạn | ☐ | ☐ |
| C14.3 | Mở bàn phím (cả bàn phím tiếng Nhật) ở form đăng ký, thư viện, chat, flashcard | Bàn phím không che ô nhập hay nút gửi | ☐ | ☐ |
| C14.4 | Tai thỏ, thanh Home, màn hình nhỏ, cỡ chữ lớn | Không tràn, không bị cắt | ☐ | ☐ |
| C14.5 | Android Back và iOS vuốt quay lại ở các form dở dang | Hỏi xác nhận khi có dữ liệu chưa lưu | ☐ | ☐ |
| C14.6 | Xoay màn hình / đa nhiệm / chuyển app rồi quay lại | Trạng thái giữ nguyên, không crash | ☐ | ☐ |

## Giai đoạn D — Nghiệm thu và ghi lỗi

**Đạt khi:** A đạt toàn bộ (sau khi sửa lỗi typecheck); B không có FAIL (WARN đã giải thích được); C không còn dòng nào lỗi mức Nghiêm trọng/Cao trên cả hai nền tảng, hoặc nền tảng chưa thử được ghi rõ là "chưa kiểm thử".

**Mức độ lỗi:** Nghiêm trọng = crash, mất dữ liệu, lộ dữ liệu người khác, mất tài khoản · Cao = chức năng chính không dùng được · Trung bình = sai kết quả nhưng có đường vòng · Thấp = giao diện/văn bản.

**Mẫu ghi lỗi:**

```
ID dòng: C7.7      Thiết bị: Pixel 7 / Android 15 (hoặc iPhone 13 / iOS 18)
Bản chạy: APK development | preview | Expo Go      Mức độ: Cao
Các bước: 1) … 2) …
Kết quả thực tế: …
Kết quả mong đợi: …
API/log liên quan (không dán token): …
Ảnh/video: …
```

**Hồi quy:** sau mỗi lần sửa lỗi, chạy lại Giai đoạn A + B, rồi chỉ chạy lại các dòng C liên quan và các dòng cùng nhóm.

## Tệp thêm vào dự án

- `mobile/docs/TEST_FLOW.md` — tài liệu này
- `mobile/scripts/run-test-flow.mjs` — bộ chạy tổng
- `mobile/scripts/smoke-extra.mjs` — smoke bổ sung

Không sửa tệp nào có sẵn. Nếu muốn có lệnh `npm`, thêm vào `scripts` của `mobile/package.json`:

```json
"smoke:extra": "node --env-file-if-exists=.env scripts/smoke-extra.mjs",
"test:flow": "node --env-file-if-exists=.env scripts/run-test-flow.mjs"
```

Nên thêm `test-reports/` vào `mobile/.gitignore`.
