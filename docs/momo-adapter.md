# MoMo · phạm vi kỹ thuật Phần A

SenpaiAI dùng tài liệu MoMo Developers v3, luồng thanh toán ví một bước `captureWallet`, API cổng `/v2/gateway/api`. Giao dịch dùng số nguyên VND. Nhánh này chỉ được kiểm tra ngoại tuyến với dữ liệu tự tạo.

## Hợp đồng và điểm cần nhà cung cấp xác nhận

- [Tạo phiên và chữ ký IPN](https://developers.momo.vn/v3/docs/payment/api/wallet/onetime/) và [quy tắc nhận IPN](https://developers.momo.vn/v3/docs/payment/api/result-handling/notification/). Máy chủ ký các trường theo thứ tự của từng API. IPN hợp lệ nhận HTTP 204 sau khi lưu, trong thời hạn phản hồi 15 giây. Trình duyệt chỉ dẫn người dùng về màn hình tra cứu có xác thực.
- **Cần MoMo xác nhận trước khi nghiệm thu**. Bảng chữ ký phản hồi tạo phiên có đoạn `payUrl=&payUrl` trong khi ví dụ JSON thiếu trường chữ ký. Nhánh trả về chữ ký của API tạo phiên đang bị chặn trong `MoMo.post`. Với phản hồi theo ví dụ không có trường này, máy chủ kiểm tra TLS, tên miền, đường dẫn, mã đối tác, mã đơn, mã yêu cầu, thời điểm và tiền. Phản hồi đó chỉ được dùng để mở trang thanh toán. Cần kiểm tra bằng tài khoản thử của đúng nhà bán trước khi cân nhắc thu tiền.
- [Truy vấn trạng thái](https://developers.momo.vn/v3/docs/payment/api/payment-api/query/), [hoàn tiền](https://developers.momo.vn/v3/docs/payment/api/payment-api/refund/), [mã kết quả](https://developers.momo.vn/v3/docs/payment/api/result-handling/resultcode/) và [chống trùng](https://developers.momo.vn/v3/docs/payment/api/result-handling/idempotency/). Hệ thống dùng môi trường theo [quy trình tích hợp](https://developers.momo.vn/v3/docs/payment/onboarding/integration-process/).
- [Hướng dẫn và dữ liệu thử chính thức](https://developers.momo.vn/v3/docs/payment/onboarding/test-instructions/). Không sử dụng tài khoản thật trong kiểm thử tự động.

## Ranh giới xử lý

Mỗi đơn có một mã ngẫu nhiên do máy chủ cấp. Mã này định danh cả đơn và lần khởi tạo ở MoMo. Khi mất phản hồi, chỉ gửi lại cùng thao tác và mã yêu cầu. Hạn đơn do máy chủ quản lý qua `PAYMENT_TTL_MINUTES`. Tài liệu ví đang dùng không xác định trường thời hạn của phía cổng. Thanh toán sau hạn cần kiểm tra thủ công.

Worker kiểm tra sau hai phút, sau đó mỗi năm phút với đơn chờ, hằng ngày với đơn đã đóng. Sự cố mạng giữ đơn trong hàng đợi. Truy vấn có thể xác nhận các trạng thái thất bại, hủy, hết hạn. Chỉ IPN có chữ ký hợp lệ và khớp đơn mới cấp gói. Hàng đợi nằm ở Quản trị AI → Thanh toán. Đối soát xuất CSV theo các đơn mà hệ thống biết mã. API truy vấn theo mã không cho phép phát hiện khoản thu ngoài danh sách đơn này. Đã để ngỏ việc nhập sao kê độc lập cho tới khi có tài liệu báo cáo của đối tác.

Dùng bảng `payment_checks` và `payment_metrics` từ revision 0057. Bộ đếm cùng cửa sổ một phút dùng chung giữa các worker. Đơn đã tạo giữ chỗ trong hạn mức ngày, kể cả khi hủy. Lỗi mạng sau yêu cầu hoàn tiền chuyển sang kiểm tra thủ công. Không tự tạo yêu cầu hoàn mới khi kết quả chưa rõ.

Cấu hình công khai nằm trong `backend/env.example`. Các khóa `MOMO_ACCESS_KEY`, `MOMO_SECRET_KEY` chỉ đọc từ môi trường tiến trình. Chế độ thật yêu cầu cấu hình sản xuất riêng, cờ cho phép, HTTPS và truy vấn thành công một đơn kiểm tra đã thanh toán của đúng đối tác tại miền sản xuất. Bộ kiểm tra có hiệu lực năm phút. Cần cấu hình IP theo danh sách được MoMo xác nhận cho đơn vị nếu có, để trống khi chưa có. IP được lấy từ kết nối tới máy chủ, chỉ tin thông tin chuyển tiếp từ proxy đã xác thực. Tắt ghi chuỗi truy vấn, nội dung yêu cầu và phản hồi ở proxy, APM và công cụ gỡ lỗi cho các tuyến thanh toán.

## Phần B · Tài liệu vận hành

- [Kiểm thử bằng giả lập và MoMo Sandbox](momo-sandbox.md) — tạo ví thử, cấu hình đường hầm, chạy từng ca, đọc cảnh báo và tra cứu sai lệch.
- [Danh sách kiểm tra trước khi thu tiền thật](momo-live-checklist.md) — điều kiện duyệt, giao dịch giới hạn, đối chiếu sao kê, dừng thu và quay lại môi trường thử.

## Xoay khóa

Tạm dừng tạo phiên mới và hoàn tiền. Ghi lại mã đơn đang chờ qua báo cáo. Thống nhất thời điểm đổi khóa và cách MoMo phát lại IPN cũ. Cập nhật đồng bộ cặp khóa trong kho bí mật cấp biến môi trường, khởi động lại các tiến trình API và worker. Kiểm tra sức khỏe, truy vấn các đơn đang chờ và theo dõi số IPN bị từ chối. Thu hồi khóa cũ theo xác nhận của MoMo. Nếu khóa bị lộ, khóa ngay tại nhà cung cấp và giữ các đơn chưa xác nhận trong hàng đối soát. Không đưa giá trị khóa vào lệnh, tệp ví dụ, yêu cầu hỗ trợ hay nhật ký.
