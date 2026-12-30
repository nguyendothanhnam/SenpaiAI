# Nội dung ngữ pháp tiếng Việt ngoại tuyến

`grammar_vi.json` chứa bản dịch tự động của các chuỗi tiếng Anh trong 904 bài học
đã ghim ở `grammar_sources/manifest.json`. Giữ nguyên câu tiếng Nhật, cách đọc và
bản Anh. Không ghi đè cơ sở dữ liệu hoặc nội dung bài học do người dùng chỉnh sửa.
API chỉ dùng bản dịch nếu chuỗi nguồn vẫn khớp chính xác bản gốc.

- Nguồn bài học và ghi công: xem `grammar_sources/README.md` cùng manifest.
  Bản phái sinh theo CC BY-SA 4.0; thông tin nguồn/giấy phép vẫn được trả về trong
  API chi tiết và hiển thị ở mục nguồn bài học.
- Công cụ chuẩn bị: [Helsinki-NLP/opus-mt-en-vi](https://huggingface.co/Helsinki-NLP/opus-mt-en-vi),
  revision `989c9fb9ec63987901022baf0182dcec3e149be6`, chạy cục bộ bằng CTranslate2.
- Dịch riêng từng câu để giảm bỏ vế. Cấu trúc dùng `grammar_vi_terms.json`,
  không để mô hình đoán nghĩa của thuật ngữ như Noun/Verb. Các hiệu chỉnh rõ ràng
  ở `grammar_vi_overrides.json` được ưu tiên khi đọc và không bị script tạo lại xóa.
- Đây không phải toàn bộ nội dung đã được giáo viên thẩm định. Giao diện chi tiết
  có nhãn bản dịch tự động; vẫn có thể có câu dịch chưa tự nhiên hoặc chưa chuẩn.

Ứng dụng chỉ đọc JSON, **không cần cài mô hình, thư viện dịch hoặc gọi dịch trực
tuyến khi chạy**. Các công cụ và trọng số chuẩn bị nằm trong `tmp`, không thuộc
dependency của ứng dụng và không cần đưa lên máy chủ.

Nếu cần tạo lại, chuẩn bị model int8 CTranslate2 và tokenizer Marian cục bộ đúng
revision trên, rồi chạy từ thư mục backend:

```powershell
venv/Scripts/python.exe scripts/build_grammar_vi.py --model ../tmp/grammar-en-vi-int8 --tokenizer <thu-muc-tokenizer-cuc-bo> --tools ../tmp/grammar-ct2-tools --tools ../tmp/grammar-translation-tools
```

Các package chuẩn bị được ghi ở đầu script; cài vào thư mục tools riêng nếu cần.
Script không tải mạng, không dùng DB và có checkpoint trong `tmp` để chạy tiếp.
