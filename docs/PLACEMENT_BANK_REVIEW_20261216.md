# Rà soát test đầu vào — 16/12/2026

Đã tích hợp ngân hàng N5–N1: mỗi cấp 10 từ vựng, 10 kanji, 10 ngữ pháp, 6 đọc hiểu. Tổng 180 câu viết; thêm một đoạn văn với ba câu hỏi mỗi cấp.

Sửa nội dung: N5 #9 thêm ngữ cảnh hiện tại; N3 #4 chuyển sang mẫu 忘れないように và cập nhật giải thích, #6 bỏ phương án 限らない có thể tạo câu hợp lệ khác, #10 làm rõ tương phản và bỏ các lựa chọn chỉ nguyên nhân; N1 #1 dùng chủ thể ban tổ chức cho 中止を余儀なくされた, #6 thay lựa chọn gây trùng の khi ghép câu. Mỗi cấp và độ khó thực tế vẫn cần chuyên gia thẩm định, đặc biệt N2/N1. Nội dung chưa được hiệu chuẩn.

Người dùng chọn giữ đủ năm kỹ năng. Bộ nhập mặc định tạo draft; --pilot công bố nội dung tham khảo với is_demo=True; --demo-n5 giữ cách nhập demo cũ. Nhập lại không tạo bản mới, sửa nội dung tạo phiên bản mới và không sửa snapshot lượt cũ. Pilot không xác nhận trình độ hồ sơ.

Phần nghe dùng tối đa 10 đoạn từ bài seed đã công bố ở đúng cấp. Kiểm tra tệp nằm trong thư mục media, tồn tại, có mốc thời gian hợp lệ; không dùng audio cấp khác thay thế. Dạng nghe hiện là nhận diện câu nghe được, chưa phải nghe hiểu đã hiệu chuẩn.

Đã nhập DB cục bộ 210 câu mới: 180 viết và 30 nghe. Nhập lần hai tạo 0 phiên bản mới. Giữ nguyên bộ demo N5 cũ.

| Cấp | Viết mới | Nghe mới | Trạng thái |
|---|---:|---:|---|
| N5 | 36 | 10 | Mở tham khảo |
| N4 | 36 | 10 | Mở tham khảo |
| N3 | 36 | 10 | Mở tham khảo |
| N2 | 36 | 0 | Khóa, thiếu nghe |
| N1 | 36 | 0 | Khóa, thiếu nghe |

Giao diện hiển thị kỹ năng thiếu của từng cấp bị khóa. Thông báo pilot dùng chung cho mọi cấp.

Kiểm tra: validator đạt cho 180 câu viết; 43 backend tests và 12 frontend tests pass; locale check và production build pass. Backend kiểm thử từng cấp với dữ liệu viết thật và listening fixture, chấm điểm, idempotency, draft/pilot và lifecycle tài khoản. Fixture lifecycle được cập nhật để tạo các bảng mới mà export/reset/delete đang dùng; SQLite đăng ký hàm char_length. Chưa kiểm thử thủ công toàn bộ trình duyệt và nghe từng clip thực tế.

N2/N1 cần ít nhất sáu câu nghe được công bố cùng audio hợp lệ để mở. Ngân hàng hiện chưa có dữ liệu này. Không tự bỏ kỹ năng nghe hoặc gán trình độ xác minh.

Chạy từ backend:

```powershell
.\venv\Scripts\python.exe scripts/validate_placement_bank.py
.\venv\Scripts\python.exe scripts/import_placement_questions.py --pilot
.\venv\Scripts\python.exe -m pytest tests/test_placement_bank.py tests/test_placement_v2.py tests/test_placement.py -q -p no:cacheprovider
```
