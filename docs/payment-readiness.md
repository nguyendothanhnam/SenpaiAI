# Chuẩn bị thu tiền gói AI

Bản nháp phục vụ kiểm thử và rà soát của giảng viên hoặc chuyên gia. **Chưa được rà soát pháp lý.** Tài liệu này không phải tư vấn pháp lý hay thuế. Kiểm thử dùng dữ liệu giả. Việc duyệt nội dung và quyết định thu tiền thuộc đơn vị vận hành.

## Người mua

1. Trên web, đọc [Điều khoản](/payments/terms), [Thanh toán và hoàn tiền](/payments/refund), [Quyền riêng tư](/payments/privacy) và [Liên hệ và hỗ trợ](/payments/support). Đây là đường dẫn trên website của ứng dụng. Khách có thể đọc văn bản và liên hệ. Cần đăng nhập để truy vấn đơn. Trên Expo, mở màn hình gói AI, chọn từng mục để đọc.
2. Đọc lại gói, giá, thuế, thời hạn, kỳ bắt đầu, hạn mức, đơn vị bán và ba văn bản. Đánh dấu đồng ý để mua. Từng lần đặt đơn đều bắt đầu với ô trống. Khi văn bản đổi, mở lại xác nhận và đọc lại phiên bản mới.
3. Vào lịch sử, mở chi tiết đơn đã trả, chọn In và chọn lưu PDF trong hộp thoại trình duyệt. Biên nhận ghi khoản thu ban đầu bằng số và chữ, từng khoản hoàn và số tiền ròng. Số biên nhận giữ nguyên khi in lại. Bản thử được đánh dấu. Đây là biên nhận thanh toán, không thay thế hóa đơn điện tử. Hệ thống gửi thông báo trong ứng dụng. Chưa tìm thấy dịch vụ gửi email giao dịch trong mã.
4. Nếu đã chuyển tiền nhưng chưa có quyền, kiểm tra ngày bắt đầu và tài khoản. Trong chi tiết đơn, chọn hỗ trợ hoặc nhập mã đơn từ lịch sử tại trang hỗ trợ. Xác nhận yêu cầu và đọc kết quả. Tránh trả lần nữa. Chỉ gửi mã đơn, thời điểm và số tiền qua địa chỉ đã công bố. Không gửi OTP, mật khẩu, số thẻ hoặc ảnh chứa các dữ liệu này.

## Cấu hình và triển khai

- Từ thư mục backend, kiểm tra `alembic current`, `alembic heads` và lịch sử trên một bản sao biệt lập. Chỉ áp dụng `alembic upgrade 0058` sau khi sao lưu, thử phục hồi và xác minh các revision trước. 0058 nối 0057, thêm `order_records`, điền số biên nhận theo mã đơn và kiểm tra cột, chỉ mục trước khi tạo. Không hạ revision bằng cách xóa chứng cứ. Khi quay lui mã ứng dụng, bảo vệ đường tạo đơn để không bỏ qua xác nhận.
- Phát hành backend, web và Expo đồng bộ trước khi cho phép đặt đơn. API đọc cũ được bổ sung trường. Client cũ gửi đơn thiếu xác nhận nhận 422. Giữ trang lịch sử và hỗ trợ khả dụng khi tạm dừng bán. Đơn cũ chưa ghi nhận đồng ý không thể tiếp tục mở phiên mới. Đừng suy diễn sự đồng ý từ một lần thanh toán. Xác nhận từ cổng cho khoản thực thu vẫn cần được xử lý.
- Cấu hình các giá trị công khai sau trong môi trường máy chủ. Để trống thông tin chưa xác định khi chạy thử. Mọi trường bên bán đều có thể xuất hiện công khai và trong bản lưu của đơn.

| Biến | Việc cần xác nhận |
| --- | --- |
| `SELLER_NAME`, `SELLER_ADDRESS`, `SELLER_TAX_ID` | Tên và địa chỉ đơn vị bán. Mã số thuế chỉ điền khi có. |
| `SELLER_SUPPORT_EMAIL` | Địa chỉ công khai có người trực. Thử gửi và nhận từ bên ngoài. |
| `SELLER_TAX_INCLUDED` | Chọn true nếu giá đã gồm thuế hoặc false nếu chưa gồm. Cờ chỉ điều khiển ghi chú. Máy chủ thu đúng tổng trên đơn, chưa có bước tính thêm thuế. |
| `FINANCIAL_RETENTION_DAYS` | Số ngày từ lúc đặt đơn và tính lại khi trả tiền cho bản sao người mua trên biên nhận. Khi chưa cấu hình, việc tự xóa theo thời gian chưa chạy cho các đơn này. Xóa tài khoản luôn gỡ liên kết. |
| `PAYMENT_POLICY_REVISION` | Mã lần phát hành, mặc định draft-1. Thay khi phê duyệt bản mới. |
| `PAYMENT_POLICY_APPROVED` | Mặc định false. Chỉ bật sau khi duyệt nội dung hai ngôn ngữ, thông tin bán hàng, các mốc hoàn và quyền riêng tư. |

- Đọc nội dung ở `backend/app/i18n/{vi,en}/payments.json`, mục `legal`. Biên tập và duyệt đồng thời hai ngôn ngữ. Trước khi đưa bản sửa lên, chuyển lại trạng thái nháp và tắt tạo phiên thu thật. Khởi động lại các máy chủ cùng phiên bản. Kiểm tra `GET /api/payments/publication` trên từng bản triển khai. Máy chủ tính mã phiên bản từ nội dung hai ngôn ngữ, thông tin bên bán, thời hạn lưu, trạng thái duyệt và mã phát hành. Bất kỳ thay đổi nào trong đó đều đổi mã. Mỗi lần phát hành cần người phê duyệt kiểm tra lại cờ duyệt.
- Chế độ live khóa tạo đơn khi thiếu tên, địa chỉ, email hợp lệ, thông tin thuế, số ngày, bản duyệt hoặc mã phát hành còn bắt đầu bằng draft. Các điều kiện sẵn sàng của MoMo vẫn áp dụng. Xem [hướng dẫn sandbox](momo-sandbox.md) và [kiểm tra chuyển môi trường](momo-live-checklist.md). Giữ mock khi chưa có tài khoản thử.

## Đơn hàng, chứng từ và hỗ trợ

- `POST /api/payments/orders` gửi các trường cũ cùng `agreement` gồm `accepted: true`, `version` lấy từ `publication.version` và `language` vi hoặc en. Dùng cùng khóa yêu cầu khi thử lại một lần mua. Máy chủ xác định tài khoản từ phiên đăng nhập và giá từ phiên bản gói. Sai phiên bản văn bản trả 409. Ghi nhận thời điểm máy chủ, ngôn ngữ, phiên bản và bản văn đầy đủ cùng giao dịch tạo đơn. Gửi lại yêu cầu thành công lấy đơn cũ và giữ nguyên lần đồng ý ban đầu.
- Đọc `GET /api/payments/orders/{code}` bằng phiên của chính người mua. `consent` chứa bản đã lưu. `receipt` có số duy nhất, ngày thu, bên bán, tài khoản người mua, email che bớt và tiền bằng chữ vi/en. Đơn miễn phí, chưa trả hoặc thất bại chỉ có chi tiết đơn. Đơn cũ đã trả có cờ `legacy` và thông tin bên bán hiện tại để tham khảo. Không giả định đó là thông tin tại thời điểm mua.
- Khi nối dịch vụ hóa đơn sau này, đọc số biên nhận, số tiền, tiền tệ, ngày thu, đơn gốc, bản chụp thông tin bán hàng và khoản hoàn từ máy chủ. Dùng bảng liên kết riêng cho chứng từ, khóa gửi chống trùng, trạng thái phát hành và điều chỉnh. Chỉ cấp dữ liệu cần thiết cho dịch vụ. Phải thiết kế riêng bước lấy thông tin người mua nếu bên phát hành cần thêm dữ liệu.
- `POST /api/payments/orders/{code}/support` yêu cầu `confirm: true` và `request_key`. Chỉ chủ đơn được gửi. Gửi lại cùng khóa lấy trạng thái hiện tại. Yêu cầu khác trên cùng đơn cách nhau ít nhất hai phút. Máy chủ hỏi cổng gốc, không giữ khóa đơn trong lúc chờ. Khi đổi nhà cung cấp hoặc cổng lỗi, máy chủ dùng kết quả chưa xác định. Cổng mô phỏng đọc trạng thái cục bộ. Truy vấn của người mua không cấp quyền hay tự hoàn tiền.
- Khi còn sai lệch, quản trị viên mở Thanh toán → Đối soát hoặc `GET /api/admin/ai/orders/review`. Kiểm tra mã đơn, số tiền, thời gian, kỳ, kết quả cổng và thông báo xác nhận. Cảnh báo trong ứng dụng chống gửi lặp. Dùng quy trình hoàn có xác nhận, lý do, khóa chống trùng và nhật ký sẵn có. Đơn chưa khớp cần đối chiếu trước khi cấp quyền. Khi chưa rõ kết quả hoàn, kiểm tra giao dịch cũ trước khi thử lại.
- Xuất dữ liệu cá nhân trong cài đặt có lịch sử đơn, bản ghi đồng ý, trạng thái hỗ trợ, thanh toán và hoàn tiền của chủ tài khoản. Bản xuất loại mã giao dịch cổng, khóa yêu cầu và dữ liệu xác thực. Chi tiết quản trị chỉ hiển thị đuôi mã giao dịch. Đối soát nội bộ vẫn cần mã gốc.

## Lưu giữ, kiểm soát truy cập và môi trường sản xuất

- Mỗi đơn lưu mốc ẩn danh riêng. Sau mốc này API ẩn ngay bản sao người mua. Tác vụ định kỳ kiểm tra mỗi phút, xử lý tối đa 500 bản sao đến hạn mỗi lượt. Theo dõi `billing_tick_failed` và số hàng quá hạn. Thay cấu hình áp dụng cho đơn mới. Việc đổi mốc cho đơn đã tạo cần quy trình riêng.
- Xóa tài khoản gỡ liên kết người mua, dữ liệu người mua trên biên nhận, khóa yêu cầu và liên kết gói. Sổ đơn, bằng chứng đồng ý và giao dịch phục vụ đối soát được giữ lại. Mốc trên không tự xóa sổ tiền. Cần phê duyệt thời hạn hồ sơ đã tách tài khoản, bản sao lưu và dữ liệu giữ riêng để giải quyết khiếu nại. Tham chiếu giao dịch vẫn có thể đối chiếu với cổng. Hạn chế quyền truy cập theo vai trò.
- Bật `APP_ENVIRONMENT=production`, `DEBUG=false`. Đặt `ALLOWED_ORIGINS` là mảng JSON các nguồn web HTTPS chính thức, `ALLOWED_HOSTS` là mảng tên máy chủ API chính xác. Đối chiếu DNS và tên miền callback trước khi cấu hình. Kiểm tra trên proxy chỉ chuyển tiếp Host đã duyệt. Tắt trang tài liệu API công khai. Không dùng wildcard hoặc cổng phát triển.
- Tách `AVATAR_MEDIA_DIR`, `SHOP_MEDIA_DIR` và `LISTENING_MEDIA_DIR` thành đường dẫn tuyệt đối riêng. Đặt ngoài mã nguồn và ngoài thư mục phục vụ web, phân quyền tối thiểu. Ứng dụng kiểm tra đường dẫn gốc, tương đối và trùng khi khởi động. Cần kiểm tra quyền hệ điều hành, liên kết thư mục, ACL và cấu hình máy chủ tệp tại môi trường đích.
- Máy chủ kiểm tra khóa phiên, các mật khẩu PostgreSQL mẫu, chế độ debug, tên miền và thời hạn phiên. Sản xuất từ chối khởi động với cấu hình rủi ro đã nhận diện. Thời hạn truy cập từ 2 đến 30 phút, làm mới từ 1 đến 14 ngày. Kiểm tra đăng xuất, thu hồi phiên và việc chuyển vòng mã làm mới. Chỉ cấp bí mật qua kho bí mật của môi trường. Tránh lưu tiêu đề xác thực, nội dung thông báo, tham số chuyển hướng và chuỗi kết nối trong nhật ký proxy, công cụ theo dõi và bản xuất.
- API thêm tiêu đề chống nhúng trang, đoán kiểu nội dung, rò đường dẫn và lưu đệm dữ liệu riêng. Trong sản xuất có HSTS và CSP cho phản hồi API. Cấu hình TLS và tiêu đề riêng tại máy chủ phát web. Xác minh CSP không chặn tài nguyên cần thiết và tính năng luyện nói. Kiểm tra HTTP chuyển về HTTPS, không để web phát tệp .env, .git, dump hoặc log.

## Sao lưu và diễn tập khôi phục

Chạy từ backend với PostgreSQL CLI cùng môi trường Python của dự án.

```powershell
.\venv\Scripts\python.exe scripts/check_payment_backup.py
```

Kịch bản tạo một cụm tạm trên 127.0.0.1 với mật khẩu ngẫu nhiên. Tạo hai đơn giả lập, áp dụng migration hai lần, sao lưu dạng custom và phục hồi sang cơ sở dữ liệu thứ hai. Kiểm tra tổng tiền từng đơn, số biên nhận, thời điểm đồng ý, khóa ngoại và chỉ mục duy nhất. Kịch bản chỉ kiểm tra cấu trúc thanh toán tối thiểu. Kết quả này chưa chứng minh khả năng phục hồi dữ liệu đang vận hành.

1. Chỉ định người chịu trách nhiệm, thời gian phục hồi tối đa, lượng dữ liệu có thể mất và thời hạn sao lưu. Dùng dịch vụ sao lưu của hạ tầng hoặc lịch sao lưu PostgreSQL được giám sát. Lưu riêng vai trò, quyền, đối tượng ngoài cơ sở dữ liệu và cấu hình cần khôi phục.
2. Dùng tài khoản sao lưu có quyền đọc đủ bảng. Cấp chuỗi kết nối qua cấu hình libpq riêng với xác thực tách khỏi dòng lệnh. Đặt thư mục đích ngoài git, mã hóa và giới hạn quyền truy cập. Với mỗi lần chạy dùng đích mới. Kiểm tra mã thoát, kích thước và mã kiểm tra toàn vẹn của tệp. Lưu một bản ở vùng độc lập.
3. Ví dụ dưới đây giả định đã có hai dịch vụ libpq, một đường dẫn mới và một cơ sở dữ liệu trống biệt lập. Kiểm tra đích bằng tên máy, cổng và tên cơ sở dữ liệu trước khi phục hồi. Tắt toàn bộ tác vụ, gửi thông báo và kết nối cổng trên máy diễn tập.

```powershell
pg_dump --dbname=service=senpai_backup --format=custom --file=$ArchivePath
pg_restore --list $ArchivePath
pg_restore --dbname=service=senpai_isolated_restore --exit-on-error --no-owner --no-privileges $ArchivePath
```

4. Kiểm tra revision, số lượng đơn và tổng tiền theo trạng thái, hoàn, quan hệ đơn–gói–biên nhận, chứng cứ đồng ý và quyền xem của hai tài khoản thử. Xác nhận lệnh xóa tài khoản và ẩn danh đã được áp dụng lại cho các bản cũ trước khi cho truy cập. Lập biên bản ngày giờ, kết quả, chênh lệch và thời gian phục hồi. Tổ chức diễn tập định kỳ và sau khi thay schema lớn.

Tham khảo kỹ thuật [PostgreSQL về sao lưu logic](https://www.postgresql.org/docs/18/backup-dump.html), [khôi phục](https://www.postgresql.org/docs/18/app-pgrestore.html), [CORS của FastAPI](https://fastapi.tiangolo.com/tutorial/cors/), [HSTS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Strict-Transport-Security) và [quản lý bí mật của OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html).

## Các mục cần phê duyệt

- Tên bên bán, mã số thuế nếu có, địa chỉ, email trực hỗ trợ, giá đã gồm thuế hay chưa và cách xử lý hóa đơn.
- Tiêu chí hoàn, hạn tiếp nhận, thời gian trả lời và thời gian dự kiến nhận lại tiền theo từng phương thức. Bản nháp ghi rõ các mốc chưa công bố.
- Nhà cung cấp AI đang bật theo tính năng, dữ liệu thực tế gửi ra ngoài, nơi xử lý và lịch lưu hoặc xóa của họ.
- Thời hạn lưu thông tin người mua, hồ sơ đối soát và bản sao lưu. Cần kiểm tra khả năng đáp ứng yêu cầu về quyền riêng tư và hồ sơ tài chính.
- Tên miền do đơn vị kiểm soát, chính sách sao lưu, người xử lý khiếu nại và người duyệt bản vi/en trước khi đổi trạng thái bản nháp.
