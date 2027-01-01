# Nhật ký quản trị SenpaiAI

## Vòng đời vật phẩm Vàng

`status` cho biết bản nháp (draft), đang bán (selling) hoặc đã lưu trữ (archived). `builtin` đánh dấu vật phẩm tích hợp. `template` là mã mẫu linh thú quy định hiệu ứng, vị trí trang bị và điều kiện sử dụng. `translations` chứa tên và mô tả tiếng Việt, tiếng Anh. `owners` đếm người sở hữu tại thời điểm xác nhận. `operation` phân biệt tạo, sửa, mở bán, lưu trữ, khôi phục và xóa. Ảnh và khóa tệp được loại khỏi bản ghi.

Triển khai migration 0055 bằng `alembic upgrade head` từ backend sau khi sao lưu. Cấu hình `SHOP_MEDIA_DIR` trỏ đến thư mục bền vững ngoài mã nguồn mà mọi tiến trình API cùng đọc và ghi được. Docker dùng thư mục con gold-shop trên volume media. Sao lưu ảnh cùng cơ sở dữ liệu. Mã đã xóa được giữ riêng để tra lịch sử giá và ngăn tái sử dụng. Nếu việc xóa tệp gặp lỗi sau khi giao dịch hoàn tất, gửi lại cùng yêu cầu xóa để hoàn tất dọn ảnh.

Web và Expo cần phiên bản hỗ trợ danh mục động một lần. Sau đó, hình nền mới dùng chung một ảnh ở chế độ sáng và tối. Vật phẩm linh thú dùng mẫu có sẵn trên máy chủ. Bảng màu của giao diện được đóng gói cùng ứng dụng.

## Kiểm kê theo mã ghi

Mã `ai_subscription_free_return` ghi gói cũ, mã gói miễn phí, ngày chuyển và lý do xác nhận của người dùng. Thời điểm chuyển theo kỳ cuối cùng và thời gian gia hạn. Máy chủ giữ nguyên các kỳ đã mua và số tiền đã thanh toán.

Mỗi dòng có id (UUID bản ghi), actor_id (số người thực hiện), actor_label (nhãn script cũ, không trả về cho web), target_id (số tài khoản liên quan), source (nguồn ghi), action (mã sự kiện), created_at (thời điểm UTC), before và after (hai ảnh chụp JSON). ∅ nghĩa là không ghi ảnh chụp đó. Dấu ? chỉ thông tin có thể vắng. Tên người, email đã che và tên gói được tra ở thời điểm đọc. Hai số tài khoản nằm trong cột riêng. Các khóa user_id, assigned_by, created_by được loại trước khi ghi ảnh chụp gói.

Các hàm ghi đều đi qua services/admin_access.audit. Nhóm tài khoản dùng services/accounts.record, api/admin_accounts.save, api/auth và services/admin_access. Gói, phiên bản, hạn mức và thanh toán dùng services/ai_packages._record, kể cả lời gọi từ services/ai_billing. Công tắc, chế độ và xuất CSV ở api/admin_ai. Vật phẩm ở api/admin_shop với dữ liệu từ services/gold_shop. Đơn hàng còn có lịch sử thanh toán riêng. Bảng dưới kiểm kê các dòng ghi vào admin_actions.

| Hành động | Trước | Sau | Ý nghĩa và cách đọc |
|---|---|---|---|
| `gold_shop_changed` | G hoặc ∅ khi tạo | G + lý do, thao tác, số chủ sở hữu | Tạo, sửa, mở bán, lưu trữ, khôi phục hoặc xóa. Khi xóa, phần sau chỉ giữ mã, loại, trạng thái đã xóa và thông tin thao tác. |
| `account_created` | ∅ | N + role, package | Tạo tài khoản và cấp mật khẩu tạm. Việc gán gói còn có dòng riêng. |
| `account_locked` | S | N + until, public, count | Khóa đăng nhập. Mỗi tài khoản một dòng. count là tổng số tài khoản trong lệnh. |
| `account_unlocked` | S | N | Mở khóa thủ công, thu hồi các phiên cũ. |
| `account_sessions_revoked` | ∅ | N | Buộc đăng nhập lại trên mọi thiết bị. state chỉ là mốc tham chiếu. |
| `account_password_reset` | S | N | Cấp lại mật khẩu tạm và thu hồi phiên. |
| `account_exported` | ∅ | N | Tạo ZIP dữ liệu. state chỉ là mốc tham chiếu. |
| `account_soft_delete` | S | D | Xóa mềm. Tài khoản vẫn có số định danh. |
| `account_purge` | S | D | Xóa vĩnh viễn. account_id cho biết số tài khoản trong các bản ghi cũ. |
| `account_auto_unlock` | ∅ | reason | Hệ thống xử lý khóa đã hết hạn khi xác thực. |
| `account_password_changed` | ∅ | reason | Người dùng thay mật khẩu tạm khi đăng nhập. |
| `account_access_changed` | A | A | Script đổi vai trò hoặc khóa AI. |
| `account_ai_lock_changed` | A | A + lý do | Bật hoặc gỡ khóa AI riêng. |
| `account_role_changed` | A | A + lý do | Quản trị viên thay vai trò. |
| `admin_account_deleted` | A | ∅ | Tài khoản quản trị bị xóa trong quy trình xóa tài khoản. |
| `ai_emergency_changed` | disabled, disabled_features | cùng trường | Dừng AI toàn hệ thống hoặc theo tính năng. |
| `ai_quota_mode_changed` | mode | mode | Thay cách áp dụng hạn mức. |
| `ai_default_changed` | package_code | package_code | Thay gói mặc định. |
| `ai_package_created` | ∅ | P | Khởi tạo gói. |
| `ai_package_changed` | P | P + lý do? | Đổi thông tin hoặc cho phép dùng gói. |
| `ai_package_assigned` | B hoặc ∅ | B | Gán gói cho một người. So với lần gán trước tại ngày bắt đầu. |
| `ai_draft_created` | V hoặc ∅ | V + lý do? | Tạo bản nháp, đối chiếu bản có trước nếu có. |
| `ai_draft_changed` | V | V | Sửa cấu hình hay ghi chú bản nháp. |
| `ai_version_superseded` | V | V | Phiên bản hoạt động cũ nhường chỗ cho bản mới. |
| `ai_version_activated` | V | V | Kích hoạt ngay hoặc đến giờ chạy lịch. |
| `ai_version_seeded` | V | V + lý do, preserved_accounts | Hệ thống điền chính sách còn thiếu cho gói mặc định v1. Số tài khoản tiếp tục dùng chính sách cũ được ghi riêng. max_input_tokens và max_output_tokens lần lượt giới hạn token vào và ra của mỗi lần gọi. |
| `ai_version_retired` | V | V + lý do? | Ngừng phiên bản và ghi thời điểm rút. |
| `ai_version_scheduled` | V | V | Thay mốc có hiệu lực. |
| `ai_schedule_rejected` | V | V + lý do | Cấu hình mô hình không còn hợp lệ khi đến hạn. |
| `ai_override_set` | L hoặc ∅ | L | Tạo hoặc cập nhật một hạn mức riêng. |
| `ai_override_removed` | L | lý do hoặc ∅ | Bỏ hạn mức riêng. Lý do cũ nằm trong L. |
| `ai_offer_activation` | V hoặc ∅ | V + lý do | So sánh phiên bản đang dùng với bản được xác nhận để bán. Có thể chưa kích hoạt. |
| `ai_order_cancel` | code, state | code, state, reason | Người mua chủ động hủy đơn. |
| `ai_subscription_granted` | ∅ | order, package_code, version, starts_at, ends_at, source | Cấp gói từ đơn trả phí hoặc miễn phí. |
| `ai_subscription_revoked` | order, state, starts_at, ends_at | order, state, revoked_at, reason | Thu hồi quyền do hoàn toàn bộ tiền. Khoảng cũ là bối cảnh. |
| `ai_payment_controls_changed` | provider, disabled, count, version | provider, disabled, count, version, reason | Thay đổi tạm dừng hoặc danh sách thử tiền thật. Nhật ký chỉ ghi tổng số thành viên cùng phiên bản. |
| `ai_refund_requested` | R | R + refund, amount, status, reason | Gửi yêu cầu hoàn tiền, lúc này còn chờ xác nhận. |
| `ai_refund_result` | R | R + refund, status, reason | Ghi kết quả xử lý. So sánh tổng đã hoàn trước và sau. |
| `ai_refund_timeout` | refund, state | refund, state, order, reason | Quá hạn xác nhận, chuyển sang kiểm tra thủ công. |
| `audit_exported` | ∅ | reason, count | Ghi lý do và số dòng khớp bộ lọc khi tạo bản CSV. |
| `audit_cleanup` | ∅ | days, cutoff, removed, reason | Ghi mốc, số ngày giữ, số dòng đã dọn và lý do trong một giao dịch. |

## Nhóm trường dùng trong bảng

| Ký hiệu | Dữ liệu lưu |
|---|---|
| S | status, role, until, must_change, public. |
| N | state chứa S, kèm reason và operation_id. |
| D | state là kết quả xóa, account_id, reason và operation_id. |
| A | role, ai_locked, active. |
| P | code, name, description, enabled. |
| V | package_code, number, state, configuration, notes, created_at, effective_at, activated_at, withdrawn_at, offer. |
| B | id, package_code, source, pinned_version, starts_at, ends_at, reason. |
| L | kind, value, expires_at, reason, created_at. |
| G | item_id, item_type, name_key, description_key, price, for_sale, display_order, version, sale_price, sale_start, sale_end, effective_price. |
| R | order, state, refunded. |

## Từ điển trường

Lý do nằm ở reason. operation_id là mã chống gửi lặp, account_id là số tài khoản, id là số lần gán gói, name_key và description_key là khóa dịch tên và mô tả vật phẩm. configuration là cấu hình AI theo từng phiên bản. Các danh sách tính năng dùng từ điển features của giao diện.

| Tên | Ý nghĩa |
|---|---|
| `status` | Trạng thái |
| `role` | Vai trò |
| `until` | Khóa đến |
| `must_change` | Phải đổi mật khẩu khi đăng nhập |
| `public` | Hiện lý do khóa cho người dùng khi đăng nhập |
| `active` | Cho phép đăng nhập |
| `ai_locked` | Chặn quyền dùng AI |
| `state` | Trạng thái |
| `package` | Gói AI |
| `mode` | Chế độ hạn mức |
| `disabled` | Dừng toàn bộ AI |
| `disabled_features` | Tính năng bị tạm dừng |
| `code` | Mã gói |
| `name` | Tên gói |
| `description` | Mô tả |
| `enabled` | Cho phép sử dụng |
| `package_code` | Gói AI |
| `number` | Số phiên bản |
| `configuration` | Cấu hình |
| `notes` | Ghi chú |
| `created_at` | Ngày tạo |
| `effective_at` | Ngày hiệu lực |
| `activated_at` | Ngày kích hoạt |
| `withdrawn_at` | Ngày ngừng dùng |
| `offer` | Thông tin mở bán |
| `price_vnd` | Giá bán (₫) |
| `term_count` | Số ngày hoặc tháng |
| `term_unit` | Đơn vị thời hạn |
| `display_name` | Tên hiển thị |
| `benefits` | Quyền lợi |
| `tier` | Bậc gói |
| `models_by_feature` | Mô hình theo tính năng |
| `models_by_task` | Mô hình theo tác vụ |
| `max_tokens_per_request` | Số token tối đa mỗi yêu cầu |
| `max_context_length` | Độ dài ngữ cảnh tối đa |
| `daily_tokens` | Token mỗi ngày |
| `monthly_tokens` | Token mỗi tháng |
| `requests_per_minute` | Yêu cầu mỗi phút |
| `allowed_features` | Tính năng được dùng |
| `on_quota_exhausted` | Khi hết hạn mức |
| `on_request_too_large` | Khi yêu cầu quá lớn |
| `provider` | Nhà cung cấp |
| `model` | Mô hình |
| `simple` | Đơn giản |
| `complex` | Phức tạp |
| `source` | Nguồn cấp gói |
| `pinned_version` | Phiên bản cố định |
| `starts_at` | Bắt đầu |
| `ends_at` | Kết thúc |
| `kind` | Loại hạn mức |
| `value` | Hạn mức riêng |
| `expires_at` | Hết hiệu lực |
| `order` | Đơn hàng |
| `version` | Phiên bản |
| `revoked_at` | Ngày thu hồi |
| `refunded` | Đã hoàn (₫) |
| `refund` | Mã hoàn tiền |
| `amount` | Số tiền (₫) |
| `item_id` | Vật phẩm |
| `item_type` | Loại vật phẩm |
| `price` | Giá Vàng |
| `for_sale` | Đang bán |
| `display_order` | Thứ tự hiển thị |
| `sale_price` | Giá ưu đãi |
| `sale_start` | Bắt đầu ưu đãi |
| `sale_end` | Kết thúc ưu đãi |
| `effective_price` | Giá thực tế |
| `cutoff` | Mốc lưu giữ |
| `days` | Số ngày lưu giữ |
| `removed` | Số dòng đã dọn |
| `count` | Số dòng đã xuất |
| `speech_to_text` | Chuyển giọng nói thành văn bản |
| `name_key` | Tên vật phẩm |
| `reason` | Lý do trước đây |
| `orderState` | Trạng thái đơn hàng |
| `refundStatus` | Kết quả hoàn tiền |

## Những trường dễ hiểu nhầm

- public quyết định máy chủ có trả lý do khóa cho chính người dùng lúc đăng nhập bị từ chối hay không. Không bật thì chỉ quản trị viên thấy. until trống là khóa không có ngày kết thúc. must_change là có thời hạn mật khẩu tạm, người dùng phải đổi mật khẩu. active trong A phản ánh cờ đăng nhập lưu trên tài khoản, còn status trong S xét cả thời điểm hết hạn và xóa mềm. ai_locked chỉ chặn AI.
- count trong lệnh khóa là số người bị khóa cùng lúc. count trong xuất CSV là số dòng. operation_id là mã tương quan yêu cầu và chống xử lý lặp. Những lệnh cũ có thể lưu nguyên mã yêu cầu. Bản ghi mới dùng mã UUID dẫn xuất. account_id là số người bị xóa. Lịch sử cũ có thể mất số nếu khóa ngoại đã bị đặt rỗng trước migration. Không thể khôi phục chính xác từ dữ liệu còn lại.
- state trong N là ảnh chụp S, trong D là kết quả xóa. Trên phiên bản AI đây là vòng đời bản nháp, đang hoạt động hoặc ngừng dùng. Trên thanh toán đây là trạng thái đơn, quyền sử dụng hoặc yêu cầu hoàn tiền tùy sự kiện. status của yêu cầu hoàn tiền là kết quả phía cổng. source trong B ghi nguồn cấp gói. pinned_version trống nghĩa là theo bản đang hoạt động. Ngày kết thúc trống nghĩa là chưa ấn định.
- Cấu hình phiên bản lưu hạn mức, danh sách tính năng, nhà cung cấp và mô hình theo tính năng hoặc độ phức tạp, cùng chính sách khi vượt giới hạn. tier so sánh cấp gói. offer trống nghĩa là không mở bán. offer_activation so sánh hai phiên bản trước khi lên lịch hay kích hoạt. Khi xử lý theo lịch, tác nhân có thể trống. Lý do máy sinh được dịch riêng.
- override chứa chỉ tiêu, giá trị riêng và hạn áp dụng. reason trong ảnh trước là lý do cũ. Với hành động gỡ, phần sau có thể chỉ còn lý do mới. Giá trị null trong ảnh là chưa đặt hoặc đã gỡ. Các trường lý do, số tài khoản, số dòng trong nhóm và mã thao tác được tách khỏi bảng so sánh.
- order hoặc code của giao dịch nhận diện đơn. refund là mã yêu cầu hoàn, amount là số tiền yêu cầu và refunded là tổng đã hoàn. Vật phẩm có khóa dịch tên và mô tả, giá gốc, giá giảm và thời gian áp dụng, giá thực trả, cờ mở bán, thứ tự hiển thị và phiên bản kiểm tra xung đột. Mã đơn dùng để đối chiếu vì web quản trị hiện chưa có trang chi tiết đơn.
- actor_id rỗng được hiển thị chung là hệ thống hoặc script. Dữ liệu hiện tại cũng dùng trường hợp này cho lần đổi mật khẩu tạm, tác vụ thanh toán và sự kiện tự động. Quy trình xóa quản trị viên cũ có thể để trống cả người thực hiện lẫn đối tượng. Các dòng cũ thiếu lý do hoặc thiếu ảnh trước được giữ nguyên. Không có trường cờ nào chưa xác định được ý nghĩa khi đối chiếu mã.

## Bất biến và vận hành

GET /api/admin/ai/audit kế thừa kiểm tra quyền quản trị và giới hạn lượt đọc tại router. Các tham số actor_id, target_id, action, limit và offset vẫn được hỗ trợ. actor khớp một phần tên hoặc email tài khoản hiện còn. kind lọc loại đối tượng chính. start và end bao gồm cả hai ngày theo múi giờ ứng dụng. reason tìm chuỗi trong lý do thao tác. Thứ tự giảm theo thời gian rồi UUID. POST /api/admin/ai/audit/export yêu cầu xác nhận và lý do. Tệp bao gồm mọi trang phù hợp, thời gian UTC, mã hành động, loại, số tài khoản đã che và lý do đã làm sạch. Chỉ sự kiện xuất có thể được thêm sau khi đọc dữ liệu.

Việc xóa người dùng từng sửa hàng loạt actor_id và target_id. Revision 0054 gỡ hai khóa ngoại SET NULL, giữ các số lịch sử, tra tài khoản còn sống khi đọc và chặn UPDATE qua trigger. Các số lịch sử vẫn là dữ liệu có thể liên kết. Cần áp dụng migration trước khi dùng bản ứng dụng mới. Với PostgreSQL, chủ sở hữu bảng nên là vai trò triển khai. Chỉ cấp SELECT và INSERT cho vai trò web, thu hồi UPDATE, DELETE và TRUNCATE. Cấp DELETE riêng cho vai trò chạy lưu giữ. Với SQLite, giới hạn quyền truy cập tệp và tách quyền vận hành bản sao lưu. Trigger chống cập nhật không thay thế phân quyền xóa hoặc bảo vệ trước chủ sở hữu cơ sở dữ liệu.

Mặc định tắt dọn nhật ký. Đặt ADMIN_AUDIT_RETENTION_DAYS trong khoảng 30 đến 36500, ví dụ 365 ngày. Tại backend, chạy `python -m scripts.cleanup_admin_audit` để đếm tối đa 500 dòng hết hạn cũ nhất. Người vận hành được phân quyền chạy lại với `--apply`, nhập lý do và xác nhận mới thực hiện một lô. Chỉ các dòng cũ hơn mốc UTC được dọn. Việc lưu mã chống lặp, dọn và ghi tổng kết dùng cùng giao dịch. Khi lỗi toàn bộ giao dịch được hoàn tác. Không đặt lịch tự chạy trên cơ sở dữ liệu dự án.

Trường văn bản tự do đi qua bộ che email và mẫu nhận diện bí mật ở lúc ghi lẫn khi đọc. Mã nhận diện thao tác không có quyền đăng nhập. Dữ liệu lịch sử đã lưu không được ghi đè. Nội dung tùy ý thiếu nhãn có thể không phân biệt được với bí mật, chẳng hạn một chuỗi ngắn được dán riêng vào lý do.
