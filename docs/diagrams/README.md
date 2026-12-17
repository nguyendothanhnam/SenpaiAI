# Bộ biểu đồ phân tích thiết kế SenpaiAI

Đây là tài sản tài liệu của [báo cáo PTTK](../bao-cao-pttk.md), không phải thành phần triển khai của ứng dụng. Các sơ đồ mô tả mã tại thời điểm khảo sát, không chứa bản ghi người học, CV, ảnh/nét viết tay thật hoặc giá trị khóa xác thực.

## Cách xem và sử dụng

Mở [thư viện biểu đồ](index.html) trong trình duyệt để xem từng hình, phóng to bằng cách mở SVG, hoặc in theo A4. CSS in chọn trang dọc/ngang theo tỷ lệ ảnh nếu trình duyệt hỗ trợ named pages; cần xem print preview trước khi xuất. Báo cáo cũng nhúng SVG cục bộ và đặt mã Mermaid trong phần có thể mở rộng dưới mỗi hình. PNG dành cho chèn vào Word/Slides; SVG giữ nét và chữ khi phóng to. Hình tổng quan và hình chi tiết bổ trợ nhau; khi in cần chọn tỷ lệ phù hợp để không thu nhỏ nhãn quá mức.

**Bảng BD-1. Thành phần bộ tài liệu và vai trò.** Số hình trong tên tệp khớp số hình trong báo cáo; một hình có cùng mã nguồn cho hai định dạng ảnh.

| Tệp | Mục đích |
|---|---|
| `hinh-X-Y.mmd` | Mã Mermaid có thể chỉnh sửa của Hình X.Y |
| `hinh-X-Y.svg` | Ảnh vector đã tải đầy đủ và kiểm tra XML/nhãn |
| `hinh-X-Y.png` | Ảnh raster đã kiểm tra chữ ký PNG và kích thước |
| `manifest.json` | Kết quả validate/render theo hình, lỗi nếu có, hash mã nguồn, hash ảnh và cơ chế tải |
| `index.html` | Thư viện tĩnh, dùng ảnh cục bộ, không cần MCP khi xem |
| `render_uml_mcp.py` | Công cụ tái lập render; chỉ đọc DSL từ báo cáo và ghi trong thư mục này |
| `update_report.py` | Chuẩn bị style và gắn ảnh đã kiểm chứng vào báo cáo |
| `review-assets-*.png` | Trang liên hệ ảnh để đối chiếu trực quan; không thay thế SVG toàn kích thước |

## Quy trình áp dụng từ UML-MCP

Đã đọc và áp dụng [skill chính](https://github.com/antoinebou12/uml-mcp/blob/main/plugins/uml-mcp/skills/uml-diagrams/SKILL.md), [hướng dẫn Mermaid](https://github.com/antoinebou12/uml-mcp/blob/main/.skill/skills/uml-mcp-mermaid/SKILL.md) và [hướng dẫn batch](https://github.com/antoinebou12/uml-mcp/blob/main/.skill/skills/uml-mcp-batch/SKILL.md) của dự án UML-MCP. Skill yêu cầu chọn từ catalog thực tế, validate trước khi render, xem xét từng kết quả batch, tải bản đầy đủ và kiểm tra ảnh/nhãn; không coi `valid=true` hay một URL là bằng chứng ảnh đã dùng được.

Máy chủ được dùng: `https://uml-mcp.vercel.app/mcp`, qua giao thức MCP HTTP; thông tin phiên bản thực tế được ghi trong manifest. Công cụ của máy chủ chưa được đăng ký thành tool thường trực trong phiên Codex này; script dùng MCP `initialize`, `tools/list`/`tools/call` theo schema được máy chủ công bố. Skill cục bộ và kết nối MCP là hai việc khác nhau; việc cài skill không tự khởi chạy hay cấu hình server cho các phiên sau.

**Bảng BD-2. Các bước kiểm chứng và giới hạn của chúng.** Kiểm chứng ảnh không thay thế kiểm thử nghiệp vụ hoặc thẩm định chất lượng AI học tiếng Nhật.

| Bước | Kiểm tra | Bằng chứng |
|---|---|---|
| Đối chiếu nội dung | Tác nhân, quan hệ, điều kiện, trạng thái và thuộc tính dựa trên code | Dẫn nguồn dưới từng hình và ma trận Bảng 11.3 trong báo cáo |
| Chọn backend | `list_diagram_types` xác nhận Mermaid và SVG/PNG | `manifest.catalog` |
| Validate | `validate_uml` với `strict=true` cho từng hình | `figures[...].validation` |
| Render | `generate_uml_batch`; xem success, error, backend attempts theo từng item | `figures[...].exports` |
| Tải đầy đủ | Thử URL renderer; nếu nhận 403, dùng `download_diagram` từng phần và lặp lại sha256 | `download_method`, `remote_sha256` |
| Kiểm tra tệp | SVG parse được, có nhãn text, không script/foreignObject; PNG có chữ ký và kích thước đúng | `text_labels`, width/height, bytes và hash |
| Trình bày | Chuẩn hóa nền trắng; mở ảnh đại diện từng loại và trang liên hệ | Ảnh cục bộ; kết quả kiểm tra trực quan ghi nhận riêng |

Các ảnh PNG/SVG có nền trắng để giữ đường nối đen khi xem bằng trình xem nền tối hoặc chèn vào tài liệu. Nhãn Mermaid dùng SVG text thay vì HTML-backed `foreignObject` vì xuất thử cho thấy nhãn bị đổi màu/thiếu tương phản. Bản ảnh tải về và bản sau chuẩn hóa có checksum riêng; `remote_sha256` là bản từ MCP, `sha256` là tệp cục bộ sau chuẩn hóa nền. Việc chuẩn hóa không đổi node, edge hoặc nội dung nhãn.

`source_sha256` được tính trên DSL UTF-8 với xuống dòng LF chuẩn hóa, đúng nội dung gửi đến MCP. `source_file_sha256` được tính trên byte thực của tệp `.mmd`, có thể dùng CRLF trên Windows. Phân biệt hai checksum này tránh kết luận sai rằng mã bị đổi chỉ do kiểu xuống dòng của hệ điều hành.

Trong lần hoàn thiện này, đã xuất 29 hình ở cả SVG và PNG, kiểm tra các trang liên hệ cho toàn bộ bộ ảnh và xem riêng các hình đại diện. Các liên kết ẩn trong Hình 3.1 chỉ giúp chia bố cục, không biểu diễn nghiệp vụ; Hình 4.11 gộp hai nhãn gửi lại vào một vòng lặp để tránh chồng chữ. ERD tổng quan Hình 6.1 có nhiều bảng, nên mở SVG toàn kích thước hoặc kết hợp các sơ đồ lớp chi tiết và Phụ lục A khi đọc, không chỉ dùng thumbnail.

## Tái lập và cập nhật

Yêu cầu Python 3 và Pillow để chuẩn hóa PNG. Có thể dùng môi trường backend hiện có nếu đã cài dependency. Việc xem bộ ảnh tĩnh không cần cài thêm gì. Các lệnh sau gọi mạng công khai và chỉ gửi DSL sơ đồ, không gửi toàn bộ báo cáo/mã ứng dụng/dữ liệu học.

```powershell
# Chạy từ gốc repository; thay python nếu cần chọn môi trường có Pillow.
$env:PYTHONIOENCODING = 'utf-8'
python docs/diagrams/render_uml_mcp.py --catalog
python docs/diagrams/render_uml_mcp.py --prepare --validate
python docs/diagrams/render_uml_mcp.py --render --batch-size 4
python docs/diagrams/update_report.py --publish
```

Nếu chỉ sửa một hình, dùng `--render --only 3.1` để validate/render lại mục đó. Script so sánh hash mã nguồn và giữ export còn hợp lệ; hình đã đổi mã phải render lại. `--publish` từ chối nếu hash mã nguồn/ảnh không khớp, giúp tránh nhúng ảnh cũ vào báo cáo mới. Sau khi cập nhật, mở lại PNG/SVG; không chỉ dựa vào exit code.

Một số giới hạn cần giữ khi biên tập: use case là chức năng, không phải chuỗi bước API; `include` không thay tiền điều kiện đăng nhập; `extend` cần điều kiện tùy chọn. Biểu đồ lớp không thêm entity/phương thức giả. Tiến độ ngữ pháp `not_started` là không có dòng DB; placement hết hạn vẫn thành `completed` với lý do expired; voice được đánh dấu chưa mount; Redis chỉ được ghi theo khai báo Compose, không được giả thành cache đang sử dụng.
