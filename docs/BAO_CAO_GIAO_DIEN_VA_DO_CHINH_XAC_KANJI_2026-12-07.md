# Giao diện nhận dạng và kiểm tra đủ 612 chữ — 07/12/2026

## Kết quả chính

Đã thiết kế lại giao diện web và khung viết Kanji trong trò chuyện, dùng chung một component và cùng chế độ CNN. Lượt này không huấn luyện lại hoặc thay trọng số mô hình. Độ chính xác với chữ viết tay thực tế vẫn là vấn đề, không thể coi việc đổi giao diện là đã sửa được chất lượng mô hình.

## Nguyên nhân xác minh trong mã

- Khung viết trước đây giãn theo cột đến gần 600–700 px; danh sách kết quả lặp dòng dài, chú thích kỹ thuật luôn mở khiến giao diện cao và khó đối chiếu chữ. Khung nhập trong trò chuyện còn có một bộ giao diện kết quả riêng.
- `HandwritingInputModal` vẫn gọi API không có `cnn_only`: `_ml_predictions` điều chỉnh điểm theo 70% CNN, 15% số nét, 10% cấp độ, 5% tần suất. Trang nhận dạng đã dùng CNN trực tiếp. Vì vậy hai nơi có thể cho thứ hạng và điểm khác nhau với cùng ảnh; khung cũ còn có thể lưu ảnh thành mẫu nhận dạng. Nay hộp thoại dùng chung luồng CNN không lưu ảnh.
- Mô hình đang chạy có 612 lớp N5–N3. Dữ liệu huấn luyện ghi nhận trước đó chủ yếu là ảnh chữ dựng từ phông chữ; có độ lệch với nét người dùng vẽ. Lượt này đo được kết quả thấp trên số ít ảnh đã xác nhận, chưa đủ dữ liệu để quy kết từng lỗi trong ảnh chụp cho một nguyên nhân duy nhất. Không có bản PNG/nét gốc của các ảnh người dùng vừa gửi để tái chạy chính xác từng hình đó.

## Giao diện mới

- Khung viết vuông tối đa 420 px; Hoàn tác/Xóa nét ở trên, nút Nhận dạng lớn ở dưới. Khi khung rỗng, nút bị khóa. Bỏ Phát lại ở biến thể nhận dạng gọn; biến thể luyện viết cũ vẫn có chức năng này.
- Ba bước ngắn thay đoạn hướng dẫn dài. Năm ứng viên thành các ô chữ lớn, có điểm mô hình và nút Xem nghĩa/Chèn chữ. Không tự chọn ứng viên đầu tiên.
- Thông tin về điểm CNN, giới hạn hỗ trợ và xử lý ảnh nằm trong mục mở rộng. Không biểu diễn điểm mô hình như phần trăm nhận dạng đúng.
- Trang Kanji chọn chữ để mở thẻ nghĩa/cách đọc; trò chuyện chọn chữ để chèn vào ô nhập. Đóng hộp nhận dạng hủy yêu cầu và bỏ kết quả cũ; mở lại có khung trống. Hộp thoại có giữ focus, Escape để đóng và nhãn truy cập.
- Dùng token theme, vi/en dùng chung. Kiểm tra sáng/tối và màn hình nhỏ. Không thêm thư viện hay migration, không xóa dữ liệu.

## Đo đủ 612 chữ

Script: `backend/scripts/audit_all_kanji_cnn.py`. Seed 20261207; CNN hiện hành, `augment=True`, không dùng số nét/cấp độ/chữ mục tiêu để điều chỉnh dự đoán. SHA256 trọng số: `f0fe80e7f50d0367e01c78cb3f977d36a5cfdcd9e1920328e7748fe0ea1f1605`.

Mỗi chữ có ba ảnh: mẫu chuẩn KanjiVG, nhiễu nhỏ ở tọa độ, chia nét thành nhiều lần nhấc bút. Tổng **1.836 ảnh / 612 chữ**, không thiếu mẫu. Bộ dựng ảnh mô phỏng chuẩn hóa khung 256 px, nét 18 px, đầu tròn và làm mượt quadratic của canvas web bằng Pillow; không phải ảnh do người viết và không phải xuất PNG giống từng pixel của trình duyệt. Kết quả áp dụng cho bộ kiểm tra này, không phải cam kết độ chính xác với người dùng.

**Trên một mẫu chuẩn cho mỗi chữ:**

| Cấp độ | Số chữ kiểm tra | Đứng đầu đúng (Top-1) | Có chữ đúng trong 5 gợi ý (Top-5) |
|---|---:|---:|---:|
| N5 | 79 | 72 | 79 |
| N4 | 166 | 149 | 164 |
| N3 | 367 | 331 | 362 |
| Tổng | **612** | **552 (90,20%)** | **605 (98,86%)** |

Còn **60 chữ không đứng đầu đúng**; **7 chữ ngoài cả năm gợi ý** trên mẫu chuẩn: 度, 質, 愛, 警, 議, 勤, 恥.

**Độ ổn định qua cả ba ảnh/chữ:** 541/612 chữ đứng đầu đúng ở cả ba ảnh; 602/612 chữ có trong Top-5 ở cả ba ảnh. Tính theo ảnh: Top-1 1.658/1.836, Top-5 1.813/1.836. Không gộp chỉ tiêu “đúng một lần” với “đúng ở mọi biến thể”.

Chi tiết công khai từng chữ, thứ hạng, dự đoán và kết quả theo biến thể:

- [Bảng CSV mở bằng Excel](KANJI_CNN_612_2026-12-07.csv).
- [JSON kết quả đầy đủ](KANJI_CNN_612_2026-12-07.json).

## Kiểm tra riêng mẫu có nhãn người dùng đã sửa

Trong 99 mục mẫu lưu hiện có, chỉ **4 ảnh có `corrected_kanji` và tệp ảnh**, thuộc 3 nhãn chữ khác nhau. Không lấy dự đoán tự động làm đáp án đúng. Không xuất ảnh, định danh mẫu, tài khoản hoặc đường dẫn riêng vào báo cáo.

| Nhóm | Số ảnh | Top-1 đúng | Top-5 đúng |
|---|---:|---:|---:|
| Tất cả ảnh có nhãn sửa | 4 | **0** | **1** |
| Chỉ nhãn thuộc 612 lớp hỗ trợ (2 chữ khác nhau) | 3 | **0** | **1** |
| Ngoài 612 lớp | 1 | 0 | 0 |

Mẫu quá ít, không chứng minh đã tách khỏi huấn luyện, không đại diện cho mọi người viết hoặc cấp độ. Tuy nhiên đây là dấu hiệu thực tế chất lượng chữ viết tay còn yếu; không dùng 90,20% trên mẫu tổng hợp để thay thế số liệu này. Không xem 95 mục chưa có nhãn xác nhận là mẫu đúng hoặc sai.

Lệnh tái chạy từ thư mục backend, không ghi DB, không thay trọng số, không đưa ảnh riêng vào đầu ra:

```powershell
venv/Scripts/python.exe scripts/audit_all_kanji_cnn.py --confirmed-samples ml/user_samples --output ../tmp/kanji-cnn-all-612.json
```

## Kiểm thử đã chạy

- Backend: **38 test đạt, 7 subtest đạt** trong nhóm audit/CNN/tra cứu/tiền xử lý/triển khai mô hình. Test mới kiểm tra tách mẫu ngoài phạm vi, bỏ mẫu không có nhãn, không lộ định danh riêng và cách tính Top-1/Top-5. Có cảnh báo Pydantic/SQLAlchemy cũ.
- Web: **37 test đạt** trong bảy file nhận dạng, tra cứu và luyện viết; bao gồm luồng chèn chữ dùng chung và đóng hộp thoại không giữ workspace. TypeScript, lint ba component sửa, kiểm tra dịch web đều đạt.
- Build web đạt; còn cảnh báo bundle lớn và Browserslist cũ. Kiểm tra dịch dùng chung phía Expo đạt.
- Chrome + localhost:3000 + CNN/API thật: vẽ 水, nhận năm ứng viên, chọn đúng chữ mở thẻ nghĩa. Xóa bỏ kết quả; mất mạng có báo lỗi, thử lại giữ nét. Trang nhận dạng kiểm tra 1440/768/390/320 px, sáng/tối, không tràn ngang; khung canvas không vượt 420 px.
- Trong trò chuyện thật: chờ tải hội thoại hiện có, mở khung nhận dạng, vẽ và gọi CNN thật, chỉ chèn 水 sau khi chọn. Mở lại không còn kết quả; Escape đóng được. Hộp thoại kiểm tra 1440/390 px không tràn ngang. Không gửi tin nhắn hoặc tạo hội thoại để kiểm thử. Ảnh tại `tmp/kanji-cnn-live-ui/`.

## File thay đổi trong lượt này

- `frontend/src/components/kanji/UnknownKanjiLookup.jsx`: bố cục mới, chọn xem nghĩa hoặc chèn chữ.
- `frontend/src/components/kanji/KanjiCanvas.jsx`: biến thể nhận dạng gọn, khung giới hạn, CTA lớn và trạng thái xử lý.
- `frontend/src/components/kanji/HandwritingInputModal.jsx`: dùng chung workspace, đóng/hủy và truy cập bằng bàn phím.
- `frontend/src/i18n/locales/vi/common.json`, `frontend/src/i18n/locales/en/common.json`: khóa dịch mới.
- `frontend/tests/kanjiCnn.test.mjs`, `frontend/tests/kanji-cnn-live-browser.mjs`: kiểm thử cập nhật.
- `backend/scripts/audit_all_kanji_cnn.py`, `backend/tests/test_kanji_cnn_audit.py`: đo đủ bộ lớp và kiểm tra cách thống kê.
- Báo cáo này, JSON và CSV kết quả đủ 612 chữ.

Không sửa API hoặc trọng số backend trong lượt này. Expo tiếp tục dùng chế độ CNN đã có; chỉ nhận thêm khóa dịch dùng chung, chưa áp dụng bố cục web mới lên màn hình native. Chưa kiểm thử trên Android/iPhone thật.

**Chưa giải quyết:** chất lượng mô hình trên chữ viết tay và chữ ngoài 612 lớp. Muốn cải thiện có căn cứ cần dữ liệu viết tay có nhãn đủ lớn, có quyền sử dụng và tách người viết giữa huấn luyện/kiểm thử; không sửa trọng số chỉ để làm đẹp điểm trên mẫu tổng hợp. Không có câu hỏi cần quyết định để dùng giao diện mới hoặc xem số liệu hiện tại. Chưa commit/push trong lượt này.
