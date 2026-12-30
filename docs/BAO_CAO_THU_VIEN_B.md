# Prompt B — thư viện, tìm kiếm và trích xuất web

Thực hiện sau Prompt A trên nhánh `mobile`, giữ nguyên phân quyền hệ thống/cá nhân và các thay đổi có sẵn. Không thêm thư viện, không chạy migration/seed/xóa dữ liệu thật. Thẻ dùng cột JSON hiện có nên không cần migration mới; revision của Prompt A vẫn là `0030`.

## Nguyên nhân thật và kết quả

| Phản ánh | Nguyên nhân xác minh trong mã trước khi sửa | Sửa |
|---|---|---|
| Không hiểu độ liên quan/mảnh vector | Nhãn kỹ thuật không có giải thích, thống kê chỉ có số. | Đổi thành điểm khớp tìm kiếm/đoạn đã lập chỉ mục; mô tả cả bốn thống kê, giải thích khi rê chuột/chạm. Điểm không phải xác suất đúng hay chất lượng nội dung. |
| Thiếu chiều sắp xếp | Chỉ có chữ cái tăng và ngày tạo giảm; tìm kiếm còn sắp xếp trên từng trang client. | A–Z, Z–A, mới/cũ theo ngày tạo; sắp xếp toàn bộ kết quả được phép xem trước phân trang, ID phụ giữ thứ tự ổn định. Tên hiển thị được chuẩn hóa dấu khi so sánh. |
| Không rõ tìm tiêu đề để làm gì | Một luồng trộn vector với dự phòng từ khóa; UI không chọn trường tìm. | Ba chế độ tiêu đề/nội dung/ý nghĩa có nhãn và mô tả. API cũ mặc định ngữ nghĩa; UI mới mặc định tiêu đề. Dự phòng từ khóa được báo rõ, không gắn điểm ngữ nghĩa giả. |
| “Của tôi” rườm rà | Bộ chọn loại/cấp và dropdown tạo phạm vi một mục vẫn hiện. | Ẩn loại/cấp khi chỉ xem của tôi, xóa điều kiện ẩn; giữ tìm/sắp xếp/thẻ. Tạo cá nhân dùng ghi chú quyền thay dropdown một mục. |
| Cần thẻ tên riêng | Chưa giới hạn/gợi ý thẻ; `JSON.contains([tag])` cũ không khớp phần tử chính xác khi mảng có nhiều thẻ. | Triển khai **thẻ riêng**, giữ loại chuẩn để phân loại/trích xuất nhất quán. Giới hạn 10 thẻ/tài liệu, 40 ký tự/thẻ, 100 thẻ khác nhau/tài khoản; gợi ý thẻ đã dùng. PostgreSQL lọc JSONB, SQLite dùng `json_each`. Quota khóa theo tài khoản; dữ liệu cũ vượt quota vẫn được giảm/tái sử dụng. |
| Đọc web thất bại/lấy quá nhiều | Trang ngắn bị loại bởi ngưỡng 80 ký tự; nhiều lỗi bị gộp; chưa trích xuất theo loại; đường dẫn Unicode chưa mã hóa cho HTTP. | Lỗi riêng cho DNS/TLS/chặn/404/máy chủ/timeout/mã hóa; giới hạn chờ DNS, xử lý charset/nén có giới hạn và URL Nhật/Việt. Lấy từ–nghĩa từ bảng/danh sách, mẫu ngữ pháp và ví dụ từ đề mục; có chế độ toàn bài, xem trước/sửa trước khi lưu. |
| Gợi ý ngữ pháp không đúng nguồn | Nhánh hiện tại chưa có khối gợi ý tài liệu riêng ở Phân tích ngữ pháp, chỉ có lời khuyên học dạng chuỗi. | API chỉ lấy tài liệu `grammar` khớp câu/mẫu, dùng quyền Prompt A. Web/Expo có khung cuộn 256 px, tổng số và xem tiếp; không cắt im lặng vài gợi ý đầu. |

Bổ sung hồi quy: bản sao cá nhân trùng tên/nội dung tài liệu mẫu vẫn giữ thẻ và văn bản do người dùng nhập; không bị lớp dịch thay bằng thẻ mẫu hoặc tìm theo bản dịch vô hình.

## API và an toàn

Giữ `results`, các đường dẫn và giá trị sắp xếp cũ; thêm `mode`, `sort`, `tag`, `total`, `fallback_used`, danh sách thẻ và API `/library/grammar-suggestions`. Yêu cầu fetch URL cũ chỉ có URL vẫn lấy toàn bài; yêu cầu mới có `document_type`, `extraction_mode` (`full`/`selected`). Không gọi AI khi trích xuất, không tự lưu bản đọc được.

Giữ kiểm tra mọi địa chỉ DNS, ghim IP, xác minh HTTPS, kiểm tra từng redirect và chặn mạng nội bộ/cổng không cho phép. Tải tối đa 2 MiB, thời hạn tải 15 giây với giới hạn từng giai đoạn, nội dung lưu tối đa 50.000 ký tự. Không âm thầm cắt rồi tuyên bố đã lấy toàn bài. Trang cần JavaScript/đăng nhập/CAPTCHA hoặc chặn tự động có thể không đọc được; UI giải thích và cho chọn nguồn khác/dán nội dung hợp lệ. Luật cấu trúc có thể bỏ sót/nhận nhầm mục, nên người dùng luôn xem trước và sửa.

## Kiểm tra thật

- **Backend: 177 test đạt**, gồm 16 test mới: sắp xếp qua phân trang, ba chế độ tìm, thẻ chính xác/quota/quyền, bản sao cá nhân, gợi ý đủ nhiều trang, trích xuất theo loại, trang ngắn Nhật/Việt, quảng cáo, chặn/chậm, DNS timeout, gzip/charset, giới hạn và redirect nội bộ. Dùng SQLite tạm và transport fixture; còn cảnh báo deprecation hiện hữu.
- **Web: 18 test đạt** trong 8 file liên quan. Có kiểm tra trạng thái tải/lỗi, bản dịch vi/en và phân trang gợi ý. TypeScript/build và ESLint các file sửa đạt; build ở `tmp/library-b-web-build`, còn cảnh báo bundle lớn/Browserslist cũ.
- **Expo: `npm run check` đạt, 183 test**, gồm TypeScript, ESLint, kiểm tra dịch/nhãn UI và test mode/sort/tag/giới hạn thẻ. Không thêm native dependency.
- **Trình duyệt thực:** Chrome headless với fixture React dùng component sản phẩm và API adapter giả. Đã thao tác và xem ảnh ở 390/1280 px, sáng/tối: không cuộn ngang; A–Z/Z–A đổi danh sách; của tôi ẩn bộ lọc; chế độ nội dung gửi đúng API; URL từ vựng xem trước/sửa được; lỗi chặn cụ thể; đủ 31/31 gợi ý trong khung 256 px; giao diện tiếng Anh hiển thị. Form nhập cũng được kiểm tra ở 390 px.
- **Chưa kiểm tra thủ công Android/iPhone thật:** không có `adb` trong PATH/vị trí SDK thông thường, không có emulator; chưa có `react-native-web`. Không cài thêm dependency chỉ để giả lập kết quả. Chrome 390 px là kiểm tra web, không thay thế Expo trên thiết bị.
- Khóa dịch vi/en đạt. Các lỗi rà chữ viết cứng toàn web ngoài phạm vi được ghi ở Prompt A không được coi là đã sửa trong lượt này. Chưa kiểm tra PostgreSQL thật/dữ liệu sản xuất.

Thử mạng thật ở tầng tải/đọc HTML, không lưu DB:

| URL | Kết quả quan sát |
|---|---|
| `https://example.com` | `library_url_tls`, 0,22 giây; giữ xác minh chứng chỉ. |
| `https://ja.wikipedia.org/wiki/日本語` | Tải/đọc HTML được trong khoảng 3 giây, 118.291 ký tự. **Vượt giới hạn lưu 50.000 ký tự**, không phải chứng nhận nhập toàn bài thành công qua API. |
| `https://vi.wikipedia.org/wiki/Tiếng_Việt` | `library_url_timeout`, khoảng 5,23 giây; trả lỗi thay vì treo. |

Không tuyên bố mọi website thật đã đọc thành công. Sáu nhóm trang tĩnh/quảng cáo/chặn/chậm/Nhật/Việt có fixture tái lập; mạng thật còn phụ thuộc trang, chứng chỉ và kết nối.

## File của lượt B

Backend:

- `backend/app/models/schemas.py`, `backend/app/api/library.py`.
- `backend/app/services/library_service.py`, `library_extract.py`, `library_localization.py`.
- Mới: `backend/app/services/library_query.py`, `library_tags.py`, `library_html.py`.
- Mới: `backend/tests/test_library_workspace.py`.

Web:

- `frontend/src/pages/Library.tsx`, `Grammar.tsx`; `frontend/src/services/api.ts`.
- `frontend/src/components/library/DocumentFormModal.tsx`; mới `GrammarLibrarySuggestions.tsx` cùng thư mục.
- `frontend/src/i18n/locales/vi/common.json`, `en/common.json`, `vi/errors.json`, `en/errors.json`.
- Mới: `frontend/tests/grammarLibrarySuggestions.test.mjs`, `library-browser.mjs`, `fixtures/library-review.html`.
- `frontend/tests/sessionTransport.test.mjs`: làm mốc thời gian test cách biên đủ xa để tránh phụ thuộc vài mili giây của máy chạy.

Expo — **có ảnh hưởng ứng dụng di động**:

- `mobile/src/api/services.ts`, `types.ts`; `mobile/src/features/library/logic.ts`.
- `mobile/src/screens/LibraryScreen.tsx`, `LibraryEditorScreen.tsx`, `GrammarScreen.tsx`.
- `mobile/src/components/library/DocumentCard.tsx`; mới `GrammarLibrarySuggestions.tsx` cùng thư mục.
- Mới: `mobile/tests/library-workspace.test.ts`; `mobile/tests/session-refresh.test.ts` chỉnh mốc test sát biên thời gian.

Tài liệu: báo cáo này. Các thay đổi Prompt A và thay đổi có sẵn được giữ nguyên.

## Chạy lại/bàn giao

Backend dùng `venv/Scripts/python.exe -m pytest` cho `test_library_workspace.py` và các test thư viện/quyền/chat/export/dữ liệu liên quan. Mobile: `npm run check`. Web: các file `*.test.mjs` liên quan, `npm run i18n:check`, build và ESLint phần sửa.

Fixture `/tests/fixtures/library-review.html`: Vite cổng 5193, Chrome headless hồ sơ tạm riêng với debug port 9276, rồi `node tests/library-browser.mjs`. Chỉ dùng dữ liệu giả. Ảnh/kết quả: `tmp/library-ui-review/`; log: `tmp/library-b-*.log`.

Không có quyết định bắt buộc đang chờ. Cần xác nhận trên Android/iPhone trước demo. Giữ loại chuẩn, cho đặt thẻ riêng; không thêm phân loại AI hoặc đổi cơ chế quyền/phiên của Prompt A.
