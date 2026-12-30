# Nguồn/chủ đề, audio hằng ngày và bộ lọc thư viện

Ngày: 05/12/2026. Sửa trực tiếp trên nhánh `mobile`, giữ các thay đổi chưa commit của đợt trước.

## Nguyên nhân và thay đổi đã xác minh

### 1. Số lượng nguồn và chủ đề bài nghe

- “Nguồn và chủ đề (0)” đếm **bộ lọc đang chọn**, không đếm nguồn/chủ đề trong dữ liệu. API danh sách chỉ trả trang bài nghe, chưa có thống kê để giao diện biết số lượng đầy đủ.
- API danh sách bổ sung `facets.sources` và `facets.topics`, gồm giá trị và số bài của mỗi lựa chọn. Thống kê tính trên toàn bộ bài đã xuất bản mà tài khoản được xem, theo JLPT/từ khóa hiện tại, trước phân trang và trước lựa chọn nguồn/chủ đề. Không liệt kê nguồn hoặc chủ đề riêng của người khác.
- Giao diện luôn hiện hai ô chọn nguồn/chủ đề, kèm dòng tổng số nguồn và chủ đề. Mỗi lựa chọn có số bài; các mã chủ đề hệ thống dùng nhãn dịch có sẵn. Bỏ nút thu gọn mang số lượng gây hiểu nhầm. Đổi cấp độ sẽ xóa nguồn/chủ đề cũ để tránh điều kiện lọc bị ẩn.
- Kiểm tra API thật với dữ liệu N3 của tài khoản kiểm tra: **5 bài, 1 nguồn, 4 chủ đề**. Yêu cầu `limit=1` vẫn trả đầy đủ các thống kê này. Đây là dữ liệu của lần kiểm tra, không phải số cố định cho mọi tài khoản.

### 2. Bài nghe hằng ngày

- **Đã tái hiện lỗi JavaScript thật:** bài nghe dùng `payload.prompt_key` nhưng không có `payload.prompt`. Thay đổi hiển thị kanji ở đợt trước truyền giá trị rỗng vào `splitKanjiText`, gây `TypeError: text is not iterable` trước khi trình phát hoạt động. Đã sửa lời hướng dẫn theo `prompt_key` và bảo vệ `KanjiText` trước dữ liệu rỗng/không phải chuỗi; có test hồi quy vi/en.
- Tệp của câu nghe đã kiểm tra không im lặng: bài nguồn dài **27,8 giây**, có tín hiệu âm thanh; câu cần chọn nằm ở **0–3.776 giây**. Vì vậy không kết luận tệp gốc mất tiếng. Luồng cũ mở cả bài và chưa bắt lỗi giải mã của thẻ audio, làm việc nghe/chọn đáp án và xử lý lỗi thiếu rõ ràng.
- Thêm `GET /daily/items/{item_id}/audio`: kiểm tra chủ sở hữu task, quyền xem bài nguồn, đường dẫn nằm trong thư mục media, câu đáp án khớp đoạn nguồn và mốc thời gian hợp lệ. Chỉ trả WAV của đúng đoạn câu hỏi; không gửi đáp án dạng chữ qua endpoint audio.
- Tệp thiếu, hỏng, không có tín hiệu, tín hiệu không đổi hoặc mốc thời gian sai được báo lỗi rõ; truy cập câu của người khác trả **404**. Không tự tải nội dung từ dịch vụ video, không tự tạo âm thanh bằng AI/TTS khi lấy đoạn nghe này.
- Bộ tạo bài mới kiểm tra đoạn WAV dùng được trước khi chọn câu nghe, tránh đưa tệp chỉ “tồn tại trên đĩa” nhưng hỏng vào nhiệm vụ.
- Web bắt lỗi tải và lỗi giải mã/phát, có nút thử lại. Đáp án bị khóa đến khi trình phát báo âm thanh dùng được, khóa lại khi audio lỗi. Expo cũng có trạng thái sẵn sàng tương ứng; chức năng ôn lại dùng cùng đoạn audio.
- Kiểm tra trực tiếp API trên backend đang chạy: **HTTP 200**, WAV **3,776 giây**, 181.292 byte. Chrome giải mã, phát và tăng `currentTime`; `muted=false`, `volume=1`, `error=null`. Không thay câu trả lời hay điểm đã lưu.

### 3. Bộ lọc thư viện

- Web và Expo chỉ giữ **JLPT, sắp xếp, loại tài liệu và phạm vi Hệ thống/Của tôi/Tất cả**. Thay lựa chọn tự áp dụng bộ lọc.
- Bỏ ô từ khóa, chế độ tìm, thẻ riêng và nút tìm/xóa tìm trong thanh lọc. API tìm kiếm cũ vẫn còn để tương thích các nơi đang dùng.
- Luôn giữ đủ bốn bộ lọc, kể cả khi chọn “Của tôi”; không tự xóa cấp độ/loại tài liệu lúc đổi phạm vi. Các lựa chọn JLPT vẫn đủ N5–N1 để không che mất điều kiện đang chọn.
- Quyền xem, sửa, xóa tài liệu và dữ liệu thẻ đã lưu giữ nguyên. Bộ lọc hiển thị 4 cột trên màn rộng, 2 cột ở kích thước vừa và 1 cột trên điện thoại.

## File thay đổi trong đợt này

Backend:

- `backend/app/api/listening.py` — thống kê nguồn/chủ đề và lọc nguồn thực tế.
- `backend/app/api/daily.py` — endpoint audio theo câu hỏi đã thuộc tài khoản.
- `backend/app/services/daily_audio.py` — kiểm tra và cắt WAV trong bộ nhớ, không ghi đè tệp gốc.
- `backend/app/services/daily_listening.py` — loại đoạn âm thanh không dùng được khi chọn câu mới.
- `backend/tests/test_media_filters_daily_audio.py` — thống kê, phân trang, quyền xem, cắt đoạn và lỗi media.
- `backend/tests/test_practice_repairs.py` — thay tệp WAV giả trong fixture bằng PCM hợp lệ để kiểm tra việc dùng được âm thanh.

Web:

- `frontend/src/pages/ListeningLessons.tsx`, `frontend/src/pages/Library.tsx` — nguồn/chủ đề và bốn bộ lọc.
- `frontend/src/components/daily/DailyAudio.tsx`, `DailyQuestion.tsx`, `DailyReview.tsx` — tải đoạn câu hỏi, trạng thái sẵn sàng/thử lại và hướng dẫn theo khóa dịch.
- `frontend/src/components/kanji/KanjiText.tsx` — không lỗi khi dữ liệu chuỗi bị thiếu.
- `frontend/src/services/api.ts` — kiểu facets và API tải đoạn nghe.
- `frontend/src/i18n/locales/vi/common.json`, `en/common.json`, `vi/errors.json`, `en/errors.json` — nhãn và lỗi dùng chung.
- `frontend/tests/libraryPermissions.test.mjs`, `frontend/tests/daily-review.test.mjs` — hồi quy bốn bộ lọc và câu nghe thiếu `prompt`.
- `frontend/tests/fixtures/media-filters-review.html`, `frontend/tests/media-filters-browser.mjs` — kiểm tra trình duyệt, lỗi giải mã và phát tệp hệ thống thực.

Expo — **có thay đổi ứng dụng di động**:

- `mobile/src/screens/LibraryScreen.tsx` — bốn bộ lọc, giữ điều kiện khi chuyển phạm vi.
- `mobile/src/screens/DailyExerciseScreen.tsx` — dùng audio theo câu hỏi.
- `mobile/src/components/daily/DailyReview.tsx` — dùng cùng đoạn nghe khi ôn tập.
- `mobile/src/components/placement/PlacementAudio.tsx` — callback trạng thái phát được, giữ tương thích các màn đang dùng.
- `mobile/src/components/questions/QuestionCard.tsx` — khóa/mở đáp án theo trạng thái audio.
- `mobile/tests/media-filters-audio.test.ts` — trạng thái media và bộ lọc native.
- Báo cáo này.

## Kiểm tra thực tế

| Kiểm tra | Kết quả |
| --- | --- |
| Backend: audio, nghe, lựa chọn bài và daily | **122 passed** |
| Toàn bộ test Expo | **197 passed** |
| Web: quyền thư viện và giao diện nghe | **10 passed** |
| Web: component ôn tập/câu nghe vi/en, thiếu `prompt` không gây lỗi | Đạt |
| Chrome: số nguồn/chủ đề, số bài từng lựa chọn, đổi nguồn | Đạt |
| Chrome: chỉ bốn bộ lọc, giữ JLPT/loại khi chuyển “Của tôi” | Đạt |
| Chrome: thư viện 320/390/768/1440 px, sáng/tối | Đạt, không tràn ngang |
| Chrome: WAV hỏng → báo lỗi/khóa đáp án → thử lại → phát đoạn WAV thực → mở đáp án | Đạt |
| API thật: số lượng toàn bộ kết quả với trang chỉ có 1 bài và đoạn WAV 3,776 giây | Đạt |
| TypeScript, lint các file TS/TSX sửa, khóa dịch web/Expo | Đạt |
| Build web production | Đạt; còn cảnh báo bundle lớn/Browserslist cũ |
| Android/iPhone vật lý và âm thanh qua loa/tai nghe thật | **Chưa kiểm tra: môi trường không có thiết bị** |

Artifacts: `tmp/media-filters-ui/results.json`, ảnh trong cùng thư mục, `tmp/media-filters-live.json`, `tmp/media-filters-mobile-tests.log`, `tmp/daily-question-clip.wav`. Test Chrome dùng API fixture cho trạng thái giao diện và WAV hệ thống thực cho phần giải mã/phát; API/ownership được kiểm tra riêng bằng pytest và HTTP trực tiếp.

Không thêm thư viện, không migration, không seed hoặc xóa dữ liệu. Revision hiện tại vẫn 0033. Backend cục bộ đã chạy code mới ở cổng 8000. Không có câu hỏi bắt buộc cần quyết định; chưa xác minh được đầu ra loa/tai nghe vật lý, nên không khẳng định đã loại trừ mọi nguyên nhân mất tiếng trên thiết bị người dùng.
