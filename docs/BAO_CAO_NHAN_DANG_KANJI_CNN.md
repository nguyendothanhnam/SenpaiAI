# Nhận dạng Kanji bằng CNN — 06/12/2026

## Phạm vi và nguyên nhân đã xác minh

Tab Nhận dạng trước đây dùng `UnknownKanjiLookup`: hiển thị đồng thời bộ lọc nghĩa/cách đọc, cấp độ, số nét, thành phần và danh sách từ điển. Những nội dung này không phục vụ luồng viết → nhận dạng → chọn chữ dự đoán mà người dùng yêu cầu.

Web và Expo gửi `lookup_mode=true`. Backend gọi CNN rồi chuyển kết quả qua `recognize_lookup`: điểm cuối chỉ gồm 15% CNN, 55% so khớp hình nét, 25% hình phủ và 5% số nét. Đây là xếp hạng lai, không phải dự đoán trực tiếp của CNN. Số lần nhấc bút khác mẫu có thể làm thay đổi thứ hạng dù hình chữ tương tự. Không có bản nét gốc/nhãn xác nhận của ảnh báo lỗi, nên không khẳng định riêng chữ trong ảnh là chữ nào hoặc nguyên nhân duy nhất khiến nó bị đoán sai.

Kiểm tra mô hình thực tế trên máy chủ: CNN 4 tầng convolution, BatchNorm/ReLU/pooling và bộ phân loại đầy đủ; 612 lớp: N5 79, N4 166, N3 367. Tóm tắt huấn luyện hiện có ghi nguồn chủ yếu là ảnh chữ dựng từ phông chữ. Độ bao phủ 612 chữ và độ chính xác trên ảnh phông chữ không chứng minh độ chính xác trên chữ viết tay thực tế. Nét dày 18 px/256 px của client đã được kiểm tra bằng đối chứng nhiều độ dày; chưa đủ căn cứ kết luận đây là lỗi duy nhất, nên không đổi đồng loạt bộ xuất ảnh của các chức năng luyện viết.

## Thay đổi

- Tab Nhận dạng chỉ còn hướng dẫn ba bước, khung viết và tối đa năm dự đoán sau khi nhận dạng. Bỏ bộ lọc và danh sách từ điển trong tab này. Chọn ứng viên mới mở thẻ nghĩa/cách đọc; không tự chọn kết quả đầu tiên.
- Thêm trường tùy chọn `cnn_only=false` vào API cũ. Với `true`, chỉ phân loại ảnh bằng CNN, không dùng mục tiêu, cấp độ, thứ tự nét, số nét hay so khớp hình học để đổi điểm. Trả `engine=kanji-cnn-v1`, `score_kind=cnn_score`, điểm CNN gốc trong `confidence` và `model_confidence`.
- Dùng trung bình softmax từ ba phiên bản độ dày mực (ảnh chuẩn hóa, mỏng hơn, dày hơn), chạy cùng một batch CNN. Không huấn luyện lại, không thay trọng số hoặc nhãn mô hình.
- Luồng tự do không lưu ảnh/nét làm mẫu huấn luyện, không sửa tiến độ hoặc điểm tài khoản. CNN không chạy, ảnh rỗng/hỏng, suy luận lỗi hoặc mạng lỗi không sinh ứng viên giả. Vẽ/xóa mới loại kết quả cũ; yêu cầu cũ bị hủy không ghi đè yêu cầu mới. Thử lại sau lỗi mạng giữ ảnh đang viết.
- Hiển thị phạm vi hỗ trợ từ model-info thật, cảnh báo chữ ngoài bộ hỗ trợ có thể bị đoán sai, phân biệt điểm xếp hạng với độ chính xác nhận dạng. Chặn việc gắn nhãn CNN cho phản hồi máy chủ cũ chưa hiểu chế độ mới.
- Expo dùng cùng chế độ CNN và bỏ bộ lọc trong màn hình nhận dạng tự do. Luồng luyện viết có chữ mục tiêu và API cho client cũ giữ hành vi cũ. Cần triển khai backend mới trước client mới.
- Vi/en qua hệ dịch dùng chung; giao diện dùng token theme, khung một cột trên màn hình nhỏ. Không thêm thư viện hoặc migration, không thao tác xóa dữ liệu.

## Kiểm tra thực tế

- Backend: **34 test đạt**, thêm 2 subtest đạt trong nhóm nhận dạng, tra cứu, tiền xử lý, triển khai mô hình. Bao gồm endpoint CNN mới, không lưu mẫu, bỏ qua gợi ý/số nét, lỗi mô hình/ảnh, batch ba ảnh và tương thích luồng cũ. Có cảnh báo Pydantic/SQLAlchemy cũ và cache pytest không ghi được; không có test thất bại.
- Web: **35 test đạt** trong bảy file liên quan nhận dạng/tra cứu/luyện viết. Cập nhật mock của kiểm thử hộp thông tin để khớp các import hiện có. TypeScript, lint component đã sửa và kiểm tra khóa dịch đạt.
- Expo: **202 test đạt** toàn bộ; typecheck, lint các file sửa và kiểm tra dịch đạt. Test màn hình thật qua React renderer xác minh chỉ gửi CNN ở chế độ tự do, không có bộ lọc, chọn đúng ứng viên, báo backend cũ, khóa khi thiếu mô hình và giữ API luyện viết cũ.
- Build web đạt sau khi chạy lại ngoài sandbox: lần đầu bị EPERM khi tạo `frontend/dist/archviz`. Build vẫn có cảnh báo kích thước bundle và dữ liệu Browserslist cũ.
- Chrome với **web thật localhost:3000 và API/CNN thật localhost:8000**: thao tác pointer vẽ 水, phản hồi `水, 米, 本, 木, 犬`; `sample_id=null`, yêu cầu chỉ có ảnh và `cnn_only=true`. Chọn 水 mở đúng hộp thông tin; xóa làm mất dự đoán; chặn mạng gây thông báo lỗi, bỏ chặn và thử lại thành công với nét vẫn giữ. Không có ngoại lệ trình duyệt.
- Kiểm tra ảnh giao diện sáng/tối ở **1440, 768, 390, 320 px**, không tràn ngang. Ảnh và kết quả tại `tmp/kanji-cnn-live-ui/` (không đưa vào Git). Đây là mô phỏng kích thước trình duyệt, **chưa kiểm tra trên thiết bị Android/iPhone thật**.

## Đo chất lượng và giới hạn

Script `backend/scripts/evaluate_kanji_cnn_flow.py` chạy lại được, không đọc mẫu riêng, không ghi DB, không thay mô hình. Seed 20261206; 20 chữ mỗi cấp N5–N3, ba biến thể/chữ = **180 ảnh tổng hợp**: bình thường, đảo thứ tự/hướng và nhiễu nhỏ, chia nét thành nhiều lần nhấc bút. Dữ liệu và kết quả chi tiết ở `KANJI_CNN_DANH_GIA.json`.

Đây là ảnh từ mẫu KanjiVG. Bộ so khớp cũ cũng dùng các mẫu này, nên phép đo thiên về bộ so khớp; **không phải bộ chữ viết tay độc lập, không thể dùng các tỷ lệ dưới đây làm cam kết cho người dùng**. Top-1 là chữ đầu đúng; Top-5 là có chữ đúng trong năm gợi ý.

| Cấp độ (60 ảnh/cấp) | Luồng lai cũ Top-1 / Top-5 | CNN một ảnh Top-1 / Top-5 | CNN mới, ba độ dày Top-1 / Top-5 |
|---|---|---|---|
| N5 | 95% / 98,33% | 81,67% / 100% | 83,33% / 100% |
| N4 | 90% / 96,67% | 90% / 100% | 90% / 100% |
| N3 | 93,33% / 96,67% | 83,33% / 95% | 85% / 95% |

Riêng 60 ảnh chia nét thành nhiều lần nhấc bút: luồng lai cũ **78,33% / 91,67%**; CNN một ảnh **83,33% / 98,33%**; CNN mới **85% / 98,33%**. Điều này tái hiện tác động của việc dùng số nét/hình từng nét để xếp hạng trong chế độ tra chữ. Với mẫu gần khuôn chuẩn, luồng lai vẫn có Top-1 cao hơn CNN mới; không tuyên bố CNN đã tốt hơn ở mọi trường hợp.

Tiền xử lý + suy luận trên CPU, cấu hình benchmark hai thread: CNN một ảnh median **9,34 ms**, p95 **25,49 ms**; CNN ba ảnh median **14,59 ms**, p95 **30,91 ms**. Đây không phải thời gian toàn bộ yêu cầu qua mạng; ba ảnh tăng chi phí để giảm nhạy với độ dày.

Lệnh tái kiểm tra từ thư mục backend:

```powershell
venv/Scripts/python.exe scripts/evaluate_kanji_cnn_flow.py --output ../tmp/kanji-cnn-flow-final.json
venv/Scripts/python.exe -m pytest tests/test_kanji_cnn_flow.py tests/test_kanji_lookup.py tests/test_kanji_recognizer.py tests/test_kanji_recognition_service.py tests/test_kanji_model_deployment.py -q
```

**Chưa giải quyết hoàn toàn:** sai số với nét viết tay ngoài phân bố huấn luyện, chữ thiếu nét/mơ hồ và chữ ngoài 612 lớp. Chưa có bộ chữ viết tay độc lập đủ nhãn để báo cáo độ chính xác thật trước/sau hoặc chứng minh một mô hình huấn luyện lại tốt hơn. Không dùng dự đoán chưa xác nhận làm nhãn huấn luyện và không thay trọng số chỉ để tăng điểm trên bộ tổng hợp. Nếu mở rộng huấn luyện tiếp, cần bộ mẫu viết tay có quyền sử dụng, nhãn xác nhận và tập kiểm thử tách theo người viết. Không có quyết định nào đang chặn việc dùng luồng CNN đã sửa.

## File thay đổi trong lượt sửa này

- Backend: `app/models/schemas.py`, `app/services/kanji_recognition_service.py`, `ml/kanji_recognizer.py`, `scripts/evaluate_kanji_cnn_flow.py`, `tests/test_kanji_cnn_flow.py`.
- Web: `src/components/kanji/UnknownKanjiLookup.jsx`, `src/services/api.ts` (thêm cờ CNN), `src/i18n/locales/{vi,en}/common.json` (nhóm `kanjiCnn`), `tests/kanjiCnn.test.mjs`, `tests/kanjiLookup.test.mjs`, `tests/kanji-cnn-live-browser.mjs`.
- Expo: `src/api/kanjiWriting.ts`, `src/screens/KanjiWritingScreen.tsx`, `tests/kanji-cnn-flow.test.ts`.
- Báo cáo này và `docs/KANJI_CNN_DANH_GIA.json`.

Các thay đổi chưa commit từ các lượt sửa trước được giữ nguyên; chưa commit/push trong lượt này.
