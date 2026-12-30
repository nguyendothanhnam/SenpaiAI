# Thư viện và phiên đăng nhập — thuyết minh bảo vệ

## Mô hình quyền

Tài liệu có trường `scope` tường minh. `system` là học liệu dùng chung, người dùng thường chỉ đọc. `personal` là tài liệu cá nhân, bắt buộc có chủ sở hữu; chỉ chủ sở hữu được đọc, sửa và xóa. API trả `scope`, `is_mine`, `can_edit`, `can_delete` để web và Expo hiển thị nhãn **Hệ thống**, **Của tôi**, bộ lọc và các nút đúng quyền. Backend luôn kiểm tra lại quyền; ẩn nút không thay thế kiểm tra quyền.

Người khác truy cập ID tài liệu riêng nhận 404. Người dùng thường sửa/xóa tài liệu hệ thống nhận 403. Chưa có cơ chế quản trị thư viện ở backend nên không mở thêm quyền quản trị qua giao diện thường. Mọi tài liệu tạo qua API, kể cả tải tệp hoặc nhập URL, đều thuộc người đang đăng nhập; client không được chỉ định chủ sở hữu hay tạo tài liệu hệ thống.

## Cô lập dữ liệu và tìm kiếm

Điều kiện quyền dùng chung áp dụng cho danh sách, chi tiết, từ khóa, ngữ nghĩa, thống kê, danh mục và nguồn để tạo bài ngữ pháp/bài nghe. Các trang gợi ý tài liệu dùng cùng API đã lọc. Khi đổi tài khoản, cache truy vấn bị hủy và xóa; giao diện cũ được tháo theo ID tài khoản.

Mỗi đoạn vector lưu `scope` và `user_id`. Truy vấn không truyền người dùng chỉ được tìm học liệu hệ thống. Đoạn cũ chưa có metadata quyền bị cách ly. Tìm kiếm thư viện còn đối chiếu ID với SQL trước và sau truy vấn vector, nên metadata cũ/sai không đủ để vượt quyền. Trò chuyện giữ chính sách hiện có: chỉ dùng học liệu hệ thống và nguồn tham khảo chung; không đưa tài liệu cá nhân vào ngữ cảnh hay trích dẫn, kể cả của người đang hỏi.

Xóa tài khoản qua API xóa tài liệu cá nhân và đoạn vector của chủ sở hữu, bao gồm vector CV cá nhân. Ràng buộc dữ liệu không cho tài liệu cá nhân thiếu chủ sở hữu. PostgreSQL dùng `ON DELETE CASCADE`; migration SQLite dùng trigger xóa trước thao tác `SET NULL` cũ để tránh tái tạo bảng đang được bài học tham chiếu. Không biến tài liệu riêng thành hệ thống khi xóa tài khoản.

## Chuyển dữ liệu cũ

Migration `0030`, tiếp sau `0029`, phân loại các dòng chưa có phạm vi: không có người tạo (bao gồm học liệu mẫu) thành hệ thống; có người tạo thành cá nhân. Migration chạy lặp không ghi đè phạm vi đã có. Không đoán chủ sở hữu từ tiêu đề. Script seed chỉ đối chiếu tài liệu hệ thống nên không ghi đè tài liệu riêng trùng tên.

Sau migration, dừng backend và chạy tại thư mục `backend`:

```powershell
python scripts/reindex_document_scope.py
python scripts/reindex_document_scope.py --apply
```

Lệnh đầu chỉ kiểm tra. Lệnh `--apply` giữ embedding, gắn lại quyền theo SQL, loại đoạn mồ côi, giữ các nguồn kỹ thuật/CV đã xác định hợp lệ, sao lưu chỉ mục cũ rồi thay tệp nguyên tử. Chạy lại không làm thay đổi kết quả. Không chạy đồng thời với backend đang ghi chỉ mục. Phiên sửa lỗi này chỉ thử trên dữ liệu tạm, chưa chạy migration hoặc `--apply` vào dữ liệu thật.

## Phiên đăng nhập

Giữ access token JWT và các trường API cũ. Đăng nhập mới trả thêm refresh token ngẫu nhiên, thời hạn access và hạn phiên. Backend chỉ lưu bản băm refresh token; mỗi lần làm mới đổi token bằng cập nhật có điều kiện nguyên tử. Token đã dùng lại, phiên hết hạn, tài khoản bị khóa/xóa hoặc phiên đã đăng xuất bị từ chối. Phiên có hạn tuyệt đối, không gia hạn vô hạn.

Mặc định access token sống 30 phút (`ACCESS_TOKEN_EXPIRE_MINUTES`), phiên refresh sống 14 ngày (`REFRESH_TOKEN_EXPIRE_DAYS`). Web và Expo kiểm tra định kỳ khi hoạt động, làm mới âm thầm trong phút cuối và thử làm mới một lần khi nhận 401. Các yêu cầu đồng thời dùng chung một lần làm mới; không tự gửi lại thao tác ghi khi lỗi mạng không rõ kết quả. Phản hồi cũ không được ghi đè token hoặc gửi lại yêu cầu dưới tài khoản khác. Expo giữ refresh token trong SecureStore; web dùng kho token hiện có của ứng dụng.

Nếu làm mới thất bại, giao diện cảnh báo. Nếu phải đăng nhập lại, hộp đăng nhập chặn tương tác nhưng giữ màn hình và nội dung đang nhập bên dưới. Cùng tài khoản tiếp tục tại đúng trang; đổi tài khoản xóa trạng thái riêng. Không cam kết giữ bản nháp sau khi người dùng tự đóng tiến trình hoặc tải lại trang. Token cũ không có refresh vẫn được backend chấp nhận tới hạn; cần đăng nhập lại một lần để có phiên mới.

Form đăng nhập khai báo `username`/`current-password`; đăng ký khai báo email, username và `new-password`, xóa trạng thái khi chuyển tab. API cũng từ chối tên/mật khẩu rỗng hoặc không đúng giới hạn đang dùng ở frontend. Thuộc tính HTML hướng dẫn autofill, không thể ép mọi tiện ích quản lý mật khẩu tuân thủ.
