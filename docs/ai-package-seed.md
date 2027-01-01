# Khởi tạo và hiệu chỉnh ba gói AI

Các giá trị ở [ai_package_presets.py](../backend/app/core/ai_package_presets.py) là **điểm khởi đầu**. Hiệu chỉnh bằng số liệu thực tế theo tính năng, nhà cung cấp và mô hình. Cấu hình mẫu để trống các lựa chọn mô hình để dùng định tuyến hiện có.

| Gói | Token/ngày | Token/tháng | Lượt/phút | Vào/lượt | Ra/lượt | Giá |
|---|---:|---:|---:|---:|---:|---:|
| Miễn phí (`default`) | 20.000 | 300.000 | 6 | 3.000 | 600 | 0 đ |
| Tiêu chuẩn (`standard`) | 80.000 | 1.500.000 | 15 | 6.000 | 1.200 | 49.000 đ/30 ngày |
| Nâng cao (`pro`) | 250.000 | 5.000.000 | 30 | 12.000 | 2.000 | 99.000 đ/30 ngày |

- **Miễn phí** dành cho các cuộc trò chuyện ngắn và phân tích ngữ pháp. Sáu lượt/phút đủ để hỏi nối tiếp, 3.000 token vào dành cho đoạn văn và lịch sử gần nhất, 600 token ra khuyến khích giải thích ngắn. Trần tháng tương đương 15 ngày dùng hết hạn mức ngày.
- **Tiêu chuẩn** thêm sinh câu hỏi AI và làm bài nghe từ thư viện. Ngữ liệu và bộ câu hỏi dài hơn cần 6.000 token vào và 1.200 token ra. Mức 15 lượt/phút cho phép luyện liên tục, 1,5 triệu token/tháng đủ cho gần 19 ngày dùng hết 80.000 token.
- **Nâng cao** thêm phản hồi giọng nói và đánh giá phỏng vấn. Hội thoại nhiều lượt cần ngữ cảnh dài hơn và nhận xét chi tiết, nên tăng lên 12.000 vào, 2.000 ra và 30 lượt/phút. Trần tháng bằng 20 ngày dùng hết 250.000 token.

Quyền được cấp theo nhóm tính năng của cổng AI hiện tại. Mỗi cấp gồm các quyền của cấp trước. Phản hồi giọng nói dùng nhóm hội thoại giọng nói, đánh giá phỏng vấn dùng nhóm thực tập. Hạn mức đầu vào dựa trên ước lượng bảo thủ của cổng AI. Khi thực thi, đầu ra bị giới hạn theo số token tối đa. Hạn mức tổng, hạn mức riêng và giới hạn tài khoản mới vẫn được xét như trước.

## Nạp dữ liệu

Từ thư mục `backend`, dùng môi trường Python của dịch vụ và tài khoản vận hành có quyền ghi. Sao lưu cơ sở dữ liệu trước khi nâng cấp. Lệnh xem trước chỉ đọc. Trước khi xác nhận, kiểm tra mã gói, chế độ, số tài khoản giữ chính sách cũ và danh sách thay đổi.

```powershell
python -m alembic upgrade 0056
python -m scripts.seed_ai_packages --dry-run
python -m scripts.seed_ai_packages --apply --confirm default,standard,pro --reason "Khởi tạo ba gói AI theo yêu cầu"
python -m scripts.seed_ai_packages --dry-run
```

Lần xem trước cuối phải có `changes: []`. Script bỏ qua mã gói trả phí đã tồn tại và dừng nếu quản trị viên đã chọn mã mặc định khác. Thay đổi, xác nhận giá và nhật ký hệ thống cùng một giao dịch. Chỉ nhập lý do nghiệp vụ. Script giữ nguyên gán gói, ngoại lệ, chế độ hạn mức và mô hình. Hệ thống thanh toán hiện dùng sandbox. Hai gói trả phí có thể thử mua hoặc gán thủ công.

Phiên bản đã kích hoạt có cấu hình bất biến. Với `default` v1, trường `initial_defaults` bổ sung chỗ trống khi đọc. Danh sách toàn bộ tính năng của bản khởi tạo nguyên gốc được nhận diện là mẫu ban đầu. Những tài khoản đang dùng phiên bản này khi nạp giữ giá trị cũ qua `ai_free_policy_snapshots`. Ngoại lệ cá nhân vẫn được áp dụng sau đó. Khi chuyển sang phiên bản khác, chính sách của phiên bản mới có hiệu lực. Số người ở bảng quản trị chỉ tính tài khoản học đang hoạt động.

## Đối chiếu giá và chi phí

**Giá API theo token chỉ có ý nghĩa khi dùng API trả phí.** Với mô hình tự chạy, đo chi phí máy, điện, lưu trữ và vận hành. Giá niêm yết trong sandbox chỉ phục vụ thử nghiệm.

Quy đổi giá đầu vào và đầu ra của nhà cung cấp về đồng trên một triệu token. Với tỷ trọng token vào là `r`, giá bình quân `P = r × giá vào + (1 − r) × giá ra`. Chi phí khi dùng hết hạn mức tháng là `hạn mức tháng / 1.000.000 × P`. Ba gói lần lượt tốn `0,3 × P`, `1,5 × P` và `5 × P`. Muốn tính cận trên an toàn cho token, lấy giá cao nhất của các chiều và mô hình được phép thay cho P. Cộng riêng phí âm thanh, công cụ, thuế và phí thanh toán.

Hệ thống đặt lại hạn mức theo tháng lịch. Kỳ bán 30 ngày có thể đi qua ngày đầu tháng. Khi kiểm tra khả năng lỗ cho một kỳ bán, cộng chi phí tối đa của từng phần tháng, lấy số token thấp hơn giữa trần tháng và số ngày được dùng trong tháng nhân trần ngày.

Sau một chu kỳ, đối chiếu số token vào/ra, tỷ lệ người chạm trần, lượt bị cảnh báo, độ dài câu trả lời và chi phí thực tế ở phân vị 50, 95 và 99. So sánh giá sau phí với kịch bản dùng hết hạn mức. Tạo bản nháp kế tiếp, chỉnh từng nhóm hạn mức, kiểm tra chênh lệch và số người bị tác động. Chạy thử trong chế độ ghi nhận rồi xác nhận kích hoạt với lý do. Quyết định chuyển chế độ thực thi là thao tác riêng.
