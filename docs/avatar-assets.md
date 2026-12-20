# Bộ avatar dựng sẵn

Các ảnh hiện tại là hình giữ chỗ nguyên bản. Mỗi ảnh dùng một biểu tượng hình học với nền màu phẳng. Tên, nhóm và đường dẫn được khai báo trong [danh mục máy chủ](../backend/app/data/avatar_catalog.py).

Đặt ảnh thay thế trong `frontend/public/avatars/` và giữ nguyên tên tệp để các lựa chọn đã lưu tiếp tục hoạt động.

| Tệp | Minh họa |
| --- | --- |
| `sakura.webp` | Hoa anh đào |
| `ume.webp` | Hoa mơ |
| `bamboo.webp` | Tre |
| `maple.webp` | Lá phong |
| `fuji.webp` | Núi Phú Sĩ |
| `wave.webp` | Sóng biển |
| `moon.webp` | Trăng lưỡi liềm |
| `sunrise.webp` | Bình minh |
| `fan.webp` | Quạt giấy |
| `lantern.webp` | Đèn lồng |
| `origami.webp` | Hạc giấy |
| `daruma.webp` | Búp bê Daruma |

- Khung vuông 128 × 128 px, định dạng WebP, nền đặc, mục tiêu tối đa 12 KiB mỗi ảnh.
- Dùng hình phẳng, ít chi tiết, tương phản rõ giữa chủ thể và nền. Giữ phần quan trọng trong vùng tròn có đường kính 96 px ở tâm ảnh để đọc được ở kích thước 32 px và khi khung bị cắt tròn.
- Dùng ảnh tự vẽ hoặc tài nguyên mà dự án có quyền sử dụng. Giữ bảng màu và độ dày nét nhất quán trong cả bộ.
