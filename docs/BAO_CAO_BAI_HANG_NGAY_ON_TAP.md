# Bài hằng ngày: cấp độ, ôn lại và giao diện

Ngày kiểm tra: 05/12/2026. Sửa trực tiếp trên nhánh `mobile`; đợt sửa này chưa commit/push.

## Nguyên nhân đã xác minh

1. `create_daily_task` nạp câu của tất cả cấp theo `daily_level_fallback_order`. Bộ chọn dùng chung ưu tiên câu mới và cơ cấu dạng bài, nên có thể chọn câu N4 khi người học N3 dù vẫn còn câu N3 để ôn lại. Không phải lỗi nhãn cấp độ.
2. `DailyChallenge` chưa có trạng thái ôn tập, và điều kiện hiển thị màn kết quả luôn thắng khi task đã hoàn thành. API `/daily/today` đã cung cấp câu trả lời, đáp án và giải thích cho các câu đã trả lời, nên không cần thêm API chấm hoặc sinh lại bài.
3. Khi bấm tiếp sau câu 9, web lấy tiến độ đã được máy chủ cập nhật rồi cộng thêm một câu nữa: `answered_items + 1 >= total_items`. Điều này có thể gọi `/daily/complete` ở **9/10**, dẫn đến màn kết quả chưa có thưởng và nút “Thử hoàn tất lại”.
4. Nút thử lại và liên kết cửa hàng không có container bố trí khoảng cách; liên kết cửa hàng thêm icon `Sparkles` ngay trước chữ “Đến”.
5. `KanjiText` có tương tác tra chữ nhưng không có kiểu chữ đậm khi hover/focus. Một số câu hỏi và đáp án vẫn hiển thị chuỗi thô thay vì dùng component này.
6. Bộ đếm đến nửa đêm tăng ngày rồi đặt giờ 17:00 UTC, chậm hơn nửa đêm UTC+7 đúng một ngày. Đây là nguyên nhân hiển thị hơn 24 giờ như trong ảnh.

## Thay đổi

- **Bài mới lấy đúng cấp JLPT hiện tại.** Khi hết câu mới, có thể ôn lại câu ở chính cấp đó; không tự lấy câu dễ hơn hoặc khó hơn. Nếu dưới ngưỡng 5 câu hợp lệ, API tiếp tục báo thiếu nội dung; nếu có 5–9 câu thì vẫn báo rõ số lượng thiếu theo cơ chế sẵn có.
- Bỏ dòng “Đang dùng câu bổ sung từ cấp khác…” trên bài hằng ngày và các dòng chú thích “ngày do máy chủ xác định”. Ngày thực tế vẫn lấy từ máy chủ, không đổi sang ngày tự tính trên thiết bị.
- Thêm **Xem lại bài hôm nay** sau khi hoàn thành trên web và Expo. Xem được câu gốc, lựa chọn, câu trả lời đã lưu, đáp án và giải thích; hỗ trợ câu trước/câu tiếp theo/trở về kết quả. Không cho sửa câu đã chấm và không gọi lại API trả lời hay thưởng trong thao tác ôn tập.
- Sửa điều kiện hoàn tất dựa vào `all_answered` từ máy chủ; không cộng lại tiến độ. Thêm key theo task/câu để form sắp xếp và nội dung nhập không lẫn sang câu kế tiếp.
- Nút thử lại/cửa hàng nằm trong hàng có `gap`, tự xuống dòng trên điện thoại. Bỏ icon ở nút cửa hàng. Khi chưa xác nhận thưởng, không hiển thị số `+0` giả định.
- Kanji tra được bôi đậm và đổi sang màu primary khi rê chuột; hỗ trợ trạng thái bàn phím tương ứng. Đưa các phần câu hỏi, đáp án và giải thích liên quan qua `KanjiText`, giữ thao tác chọn đáp án hiện có.
- Sửa bộ đếm nửa đêm mặc định UTC+7. Khi máy chủ chuyển sang task ngày mới, xóa trạng thái màn kết quả/ôn tập cũ.

**Dữ liệu cũ:** bộ bài đã được tạo trước đợt sửa giữ nguyên snapshot, câu trả lời và điểm; không viết lại câu đang làm hay đổi nhãn N4 thành N3. Điều này tránh làm sai lịch sử hoặc thay câu khi người học còn nhập đáp án. Quy tắc cấp độ mới áp dụng lúc tạo bộ bài mới. Bài cũ vẫn ôn được với nhãn cấp thực tế.

Không thêm thư viện, không migration, không seed hoặc xóa dữ liệu. Backend cục bộ đã nạp lại code mới; kiểm tra `/openapi.json` trả HTTP 200. Thay đổi ảnh hưởng Expo ở việc chọn cấp qua API, bỏ thông báo bổ sung cấp và bổ sung màn ôn tập; hover là thao tác trên web.

## File thay đổi

- `backend/app/services/daily_task_service.py` — chỉ nạp ngân hàng cùng cấp cho bài mới.
- `backend/tests/test_daily_task.py` — test cấp độ, ôn cùng cấp, thiếu dữ liệu, giữ bài cũ, trả đáp án theo chủ sở hữu.
- `backend/tests/test_exercise_selection.py` — bổ sung hai bảng hiện có từ migration 0032/0033 vào SQLite fixture xuất/xóa tài khoản để chạy hồi quy đúng schema.
- `frontend/src/pages/DailyChallenge.tsx` — ôn tập, trạng thái hoàn tất, khoảng cách nút, bỏ icon/chú thích và sửa đếm giờ.
- `frontend/src/components/daily/DailyReview.tsx` — giao diện ôn tập chỉ đọc.
- `frontend/src/components/daily/DailyQuestion.tsx` — các chuỗi kanji qua component tra chữ.
- `frontend/src/components/kanji/KanjiText.tsx` — đậm khi hover/focus.
- `frontend/src/components/grammar/FeedbackPanel.tsx`, `QuestionFillBlank.tsx`, `QuestionReorder.tsx`, `QuestionTrueFalse.tsx`, `QuestionConjugation.tsx` — hiển thị kanji trong câu hỏi và phản hồi.
- `frontend/src/services/api.ts` — bổ sung kiểu trường `explanation_details` vốn đã được API trả về.
- `frontend/src/i18n/locales/vi/common.json`, `frontend/src/i18n/locales/en/common.json` — nhãn ôn tập dùng chung web/Expo.
- `mobile/src/screens/DailyScreen.tsx`, `mobile/src/screens/DailyExerciseScreen.tsx` — mở và điều hướng phần ôn tập, bỏ thông báo cấp bổ sung.
- `mobile/src/components/daily/DailyReview.tsx` — giao diện ôn tập native.
- `frontend/tests/daily-review.test.mjs`, `frontend/tests/fixtures/daily-review.html`, `frontend/tests/daily-review-browser.mjs` — test component và trình duyệt.
- `mobile/tests/daily-review.test.ts` — test ôn tập native vi/en.
- Báo cáo này.

## Kiểm tra thực tế

| Kiểm tra | Kết quả |
| --- | --- |
| Backend: daily, sửa bộ chọn bài, lịch sử/cách ly tài khoản và ví thưởng | **72 passed** |
| Toàn bộ test Expo | **195 passed** |
| Component ôn tập web vi/en, 5 loại bài | Đạt |
| Hồi quy practice/grammar lessons web | **6 passed** |
| TypeScript web và Expo | Đạt |
| Lint các file TS/TSX đã sửa | Đạt |
| Khóa dịch vi/en web/Expo | Đạt |
| Build web production | Đạt; còn cảnh báo bundle lớn và Browserslist cũ |
| Chrome: câu 9/10 không gọi hoàn tất, form câu tiếp theo được xóa | Đạt |
| Chrome: thử hoàn tất lỗi, khoảng cách nút, không SVG trước chữ cửa hàng | Đạt |
| Chrome: xem lại/đổi câu/quay về kết quả không phát sinh POST | Đạt |
| Chrome: hover kanji có font-weight 900 và click vẫn mở tra nghĩa | Đạt |
| Chrome: 320/390/768/1440 px, sáng/tối, vi/en, đổi ngày | Đạt, không tràn ngang |
| Android/iPhone vật lý | **Chưa thử: không có thiết bị trong môi trường** |

Kịch bản Chrome dùng API fixture để kiểm tra tương tác thật của React; quyết định chọn cấp và quyền xem đáp án được kiểm tra riêng bằng backend test. Artifacts tại `tmp/daily-review-ui/` và `tmp/daily-review-mobile-tests.log`.

Không có câu hỏi bắt buộc cần quyết định. Không có lỗi đã biết còn lại trong các luồng đã kiểm tra; chưa thay snapshot của các bộ bài cũ và chưa xác minh trên thiết bị di động thật.
