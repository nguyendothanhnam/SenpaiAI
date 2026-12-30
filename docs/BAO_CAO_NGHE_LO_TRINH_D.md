# Sửa luồng video, bố cục nghe và trang tiến độ

Ngày kiểm tra: 05/12/2026. Sửa trực tiếp trên nhánh `mobile`, giữ các thay đổi A/B/C và thay đổi có sẵn. Không thêm thư viện, không chạy seed/reset/xóa dữ liệu thật. Không cần migration mới: dấu nguồn phụ đề nằm trong JSON `segments` hiện có, API chỉ bổ sung trường tùy chọn.

## Nguyên nhân đã xác minh

| Phản ánh | Kết quả kiểm tra mã và tái hiện | Thay đổi |
|---|---|---|
| Không thêm video YouTube được | Backend và web chỉ nhận watch/youtu.be/embed; URL `/shorts/M7lc1UVf-VE`, `/live/M7lc1UVf-VE` và URL dán có khoảng trắng đều bị từ chối. Đã tái hiện `video_invalid_url` trước khi sửa. Không có URL cụ thể từ nhóm kiểm thử để kết luận mọi ca đều cùng nguyên nhân. | Nhận thêm Shorts/live, chuẩn hóa khoảng trắng ngoài URL, giữ HTTPS và danh sách host/path/ID hợp lệ. Chặn host giả, thông tin đăng nhập, cổng khác, nhiều tham số `v` kể cả tham số rỗng, đường dẫn thừa, ký tự điều khiển và playlist không có video cụ thể. |
| Nhập phụ đề thất bại | VTT có header `Kind: captions` và `Language: ja` bị coi là cue, tái hiện `subtitle_invalid_format`. | Bỏ qua metadata header đúng cách, giữ cue ID, timing settings, NOTE/STYLE/REGION và văn bản Unicode. Báo riêng lỗi cấu trúc, thời gian, độ dài và số đoạn. Không âm thầm cắt phụ đề. |
| Khoảng trống hai bên lớn | `Layout` chặn nội dung ở `max-w-7xl` dù phần màn hình sau sidebar còn rộng. | Chỉ danh sách `/listening` dùng chiều rộng phần nội dung và lề 16/24 px. Các trang khác giữ khung cũ. Kiểm tra thực tế lề 24 px trên viewport 1920. |
| Ba thẻ mỗi hàng | Mã ban đầu đã có ba cột từ breakpoint `xl`; không phải hoàn toàn thiếu lưới ba cột. | Giữ ba cột trên màn hình rộng, hai cột từ 768 px và một cột ở điện thoại; đổi ngưỡng hai cột từ `sm` sang `md`. Đã đo cột bằng CSS tính toán trong khung `Layout` thật. |
| Cấp độ thành tag, bộ lọc gọn | Mã hiện tại đã có tag cấp độ với `aria-pressed`. | Giữ tag cấp độ; gom tìm kiếm/nguồn/chủ đề, thu gọn nguồn và chủ đề trên điện thoại, vẫn hiển thị trên màn hình lớn. Có chỉ báo số lọc phụ, bỏ lọc và lựa chọn nguồn video. |
| Phụ đề AI không bắt buộc | Luồng video hiện tại không gọi AI và đã nhận `segments=[]`; kiểm thử cũ cũng có trường hợp lưu chỉ URL. Không xác minh được nhận định rằng AI đang bắt buộc trong phiên bản này. | Giữ lưu video không phụ đề; nói rõ không tự tải phụ đề hoặc chạy AI từ video. Nếu người dùng cung cấp phụ đề do AI tạo, cho đánh dấu nguồn đó; lưu nhãn “Phụ đề AI · chưa kiểm duyệt” trong từng đoạn và hiển thị ở danh sách/trang video. Phụ đề người dùng cũ không bị gắn nhãn AI. |
| Trang lộ trình quá dài | `Analytics` hiển thị mục tiêu, biểu đồ, kỹ năng, lộ trình và báo cáo nối tiếp. | Bốn tab: Tổng quan, Lộ trình, Kỹ năng, Báo cáo. Chỉ phần được chọn hiện ra; giữ form/chi tiết khi chuyển tab. Nhớ lựa chọn theo tài khoản bằng localStorage; giá trị hỏng/quyền lưu bị chặn trở về mặc định an toàn. Báo cáo và chi tiết kỹ năng chỉ tải khi cần. Tab có phím mũi tên/Home/End và quan hệ ARIA. |

## Video và phụ đề

Không tìm thấy luồng tải/tách video hoặc âm thanh YouTube trong mã được kiểm tra. Video dùng IFrame Player API chính thức; endpoint âm thanh backend từ chối bài `source=video`. Whisper có trong dự án cho chức năng nhận dạng giọng nói, không được gọi để lấy phụ đề video trong luồng này.

Giữ hướng nhúng chính thức và phụ đề người dùng cung cấp. Không thêm yt-dlp, dịch vụ tải media, lấy phụ đề từ API không được tài liệu hóa hoặc cách vượt hạn chế nhúng. Chính sách YouTube hạn chế việc tải/lưu bản sao nội dung nghe nhìn nếu chưa được chấp thuận bằng văn bản; đây là lý do không thay thế lỗi nhúng bằng tải tệp. [Chính sách YouTube về nội dung nghe nhìn](https://developers.google.com/youtube/terms/developer-policies).

Trình phát dùng `youtube-nocookie.com`, `origin` của trang và `referrerPolicy=strict-origin-when-cross-origin`. Thử phát ngay trong màn hình tạo bằng cùng cơ chế chính thức. Lỗi 100 báo video không tồn tại/bị xóa/riêng tư; 101/150 báo chủ video tắt nhúng; 153 báo thiếu định danh trang nhúng. Khi đã biết video bị chặn, nút lưu bị khóa cho URL đó; có thử lại và mở nguồn YouTube trong trang phát. Tải API/trình phát có giới hạn chờ, không để thông báo tải vô hạn. [Tài liệu IFrame Player API và mã lỗi](https://developers.google.com/youtube/iframe_api_reference).

Kiểm tra URL ở backend xác nhận cú pháp/host/ID, **không chứng minh video công khai hoặc luôn cho phép nhúng**. Quyền phát được YouTube quyết định tại thời điểm dùng trình phát; có thể đổi sau khi lưu. Không thêm bước tải media hoặc khóa API bắt buộc. Nếu cần xác minh trạng thái công khai ở server trước mọi lần lưu, cần thiết kế tích hợp YouTube Data API riêng với thông tin xác thực phù hợp; chưa có yêu cầu cung cấp khóa cho bước đó.

Phụ đề: UTF-8 SRT/VTT, tối đa 1 MiB, 1–50 đoạn mỗi bài, không chồng mốc, mỗi nội dung/bản dịch tối đa 1.000 ký tự, mốc không quá 12 giờ. Có thể xem trước, sửa nội dung/mốc, gộp/tách như trước. Video chỉ có URL vẫn phát được; không tự tạo bài tập khi chưa có nội dung phụ đề. Với phụ đề dài hơn 50 đoạn, hiện cần chọn một phần phù hợp; giao diện báo giới hạn thay vì tự cắt.

## Kết quả kiểm tra thật

- **141 test backend đạt**: URL/phụ đề video, bài tập nghe, tiến độ học, sinh từ tài liệu, quyền tài liệu/phiên, sửa lỗi luyện tập C, nhiệm vụ ngày và xuất dữ liệu. Test ghi chạy trên SQLite tạm; có hai tài khoản và kiểm tra không gọi AI/TTS khi tạo video. Trong đó nhóm video + bài tập nghe có **55 test đạt**.
- **32 test web đạt**: nhóm nghe/tiến độ mới cùng hồi quy autofill, refresh phiên, quyền thư viện, gợi ý, luyện tập và bài học. TypeScript, ESLint các file sửa và `i18n:check` web đạt. Kiểm tra dịch dùng chung Expo cũng đạt.
- Build Vite thành công vào `tmp/listening-d-build-final/`. Còn cảnh báo bundle lớn/Browserslist cũ có sẵn, không xử lý bằng thêm gói ngoài phạm vi.
- Chrome headless, **component và Layout thật, API giả lập**: 320/390/768/1440/1920 px, sáng/tối; đo lưới 1/2/3 cột, lề rộng 24 px, không tràn ngang. Kiểm tra lưu URL Shorts có khoảng trắng và không phụ đề, tải VTT, đánh dấu AI và hiển thị nhãn đã lưu, lỗi thời gian giữ nội dung, cấm nhúng/khôi phục, không gọi backend audio cho video, tab nhớ lựa chọn, điều hướng bàn phím, tiếng Anh và bộ lọc phụ thu gọn. Bảy nhóm kiểm tra đạt, không lỗi JavaScript.
- **Thử YouTube thật riêng, không API giả lập**: video mẫu công khai của Google Developers `M7lc1UVf-VE` tải trong iframe chính thức trên trang HTTP localhost; đã ghi sự kiện thực `-1, 3, 1, 2` (chưa bắt đầu, đệm, đang phát, tạm dừng), không lỗi tải mạng ghi nhận. Đây chỉ là bằng chứng cho một video tại thời điểm kiểm tra, không phải bảo đảm mọi video. Không xác nhận âm thanh nghe bằng thiết bị vật lý.
- Ảnh/kết quả: `tmp/listening-d-ui-review/`, gồm `browser-checks.json`, `youtube-real.json`, `youtube-real.png`. Fixture giả lập: `frontend/tests/fixtures/listening-d-review.html`; chạy Vite 5195, Chrome debug 9278 với hồ sơ riêng rồi `node tests/listening-d-browser.mjs`. Fixture YouTube thật: `youtube-embed-review.html`, sử dụng sự kiện chính thức để quan sát trạng thái, không thay thế nội dung phát.
- `git diff --check` đạt. Không tuyên bố đã làm sạch các nhãn viết cứng cũ ngoài phạm vi toàn ứng dụng.

## File thay đổi trong lượt D

Backend:

- `backend/app/services/listening_video.py`.
- `backend/app/api/listening.py`.
- `backend/tests/test_listening_video.py`.

Web:

- `frontend/src/components/Layout.tsx`.
- `frontend/src/pages/ListeningLessons.tsx`, `Analytics.jsx`.
- `frontend/src/components/listening/VideoLessonCreator.tsx`, `VideoLessonPlayer.tsx`, `ListeningLessonCard.tsx`.
- Mới: `frontend/src/components/listening/VideoEmbedPreview.tsx`, `youtube.ts`.
- `frontend/src/utils/listeningPresentation.ts`, `frontend/src/services/api.ts`.
- Mới: `frontend/src/features/learning/section.ts`.
- `frontend/src/i18n/locales/vi/common.json`, `en/common.json`.
- `frontend/tests/listening-ui.test.mjs`, `learningProgress.test.mjs`.
- Mới: `frontend/tests/listening-d-browser.mjs`, `fixtures/listening-d-review.html`, `fixtures/youtube-embed-review.html`.
- Báo cáo này: `docs/BAO_CAO_NGHE_LO_TRINH_D.md`.

## Giới hạn và quyết định còn lại

Chưa kiểm tra trên máy tính bảng/điện thoại vật lý; đã kiểm tra web ở kích thước tương ứng trong Chrome. Expo chưa có màn hình nghe hoặc lộ trình tổng thể này, nên không tự thêm màn hình di động ngoài phạm vi. **Không đổi mã Expo trong lượt D**; API nghe bổ sung trường tùy chọn và metadata JSON, các trường/route cũ giữ nguyên. Expo dùng chung tệp dịch đã được kiểm tra khóa.

Không thể sửa quyền nhúng của video do chủ sở hữu/YouTube hạn chế; sản phẩm báo đúng nguyên nhân và không tìm cách vượt chặn. Chưa có URL lỗi cụ thể từ nhóm để kiểm tra quyền phát của chính video đó. Không có quyết định bắt buộc đang chặn bản sửa. Chỉ cần quyết định thêm nếu muốn nhận cả phụ đề dài trên 50 đoạn hoặc xác minh trạng thái công khai bằng YouTube Data API ở server; hai việc này chưa tự mở rộng trong đợt sửa lỗi.
