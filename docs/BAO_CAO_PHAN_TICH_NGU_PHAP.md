# Sửa phân tích ngữ pháp — 05/12/2026

Phạm vi: backend, web và **Expo** trên nhánh `mobile`. Giữ các thay đổi có sẵn; không reset/seed dữ liệu và không tải mô hình AI mới.

## Nguyên nhân đã tái hiện và xác minh

| Hiện tượng | Nguyên nhân thật | Xử lý |
|---|---|---|
| Có câu không phân tích được khi AI lỗi | Dự phòng cũ chỉ trả kết quả khi nhận ra một số mẫu ngữ pháp. Với `こんにちは。`, `猫。` và câu kana lạ, không có mẫu phù hợp thì service ném `grammar_analysis_failed`, API trả 503. Phần dự phòng cũ không liệt kê từ vựng. | Mọi câu hợp lệ có tiếng Nhật đều có đường phân tích từ điển/hình thái; giữ cả từ/đoạn chưa biết. Không đòi có mẫu ngữ pháp mới được trả kết quả. |
| Chờ lâu | Service có vòng thử tối đa 2 lần; mỗi lần Ollama dùng timeout mặc định 90 giây. Toàn bộ giao diện chờ kết quả cuối, không hiển thị phần đã nhận ra. Cache cũ không lưu dự phòng. | Hai giai đoạn; hạn riêng cho phần luật và AI; một lần gọi AI; cache có hạn; khởi tạo từ điển khi ứng dụng khởi động. |
| Lỗi định dạng/đầu ra | JSON sai kiểu, thiếu trường, sai ngôn ngữ hoặc mất ý phủ định/mong muốn có thể làm kiểm tra thất bại, rồi thử lại hoặc lỗi hoàn toàn. | Schema gọn, xác thực kết quả và ngôn ngữ, giữ phân tích cục bộ nếu JSON/HTTP/model lỗi. Gợi ý mẫu AI cần bằng chứng nguyên văn trong câu. |
| Không kết nối được API | Trong bước kiểm tra HTTP, cổng 8000 không có dịch vụ lắng nghe (`WinError 10061`). Không coi đây là nguyên nhân duy nhất của mọi lần lỗi trước đó. | Đã khởi động API cục bộ và kiểm tra qua HTTP thật. Tiến trình kiểm tra tắt seed/lịch nhắc, không gửi thông báo hay ghi dữ liệu mẫu. |
| Điểm độ khó khó hiểu | Đường cũ dùng điểm cố định theo nhãn cấp độ; không trả các yếu tố đóng góp. Từ vựng phụ thuộc danh sách ngắn do model tạo. | Tách từ đầy đủ, tra nghĩa/cấp theo dữ liệu; điểm có công thức và bảng bằng chứng ngay trên giao diện. |

## Luồng mới

1. Web/Expo gọi `POST /analysis/grammar` với `stage=rules`; trả từ đã tách, cách đọc, từ loại, nghĩa/cấp nếu có, mẫu nhận ra, bảng độ khó và thời gian. Hiển thị phần này ngay.
2. Sau đó gọi `stage=full` để bổ sung bản dịch và tối đa hai gợi ý mẫu AI. Dùng lại kết quả giai đoạn đầu; không chạy lại toàn bộ công việc. AI quá hạn hoặc lỗi thì giữ nguyên kết quả đã có và ghi nhãn rõ.
3. Request cũ không có `stage` vẫn được hỗ trợ, mặc định `full`. Response giữ trường cũ; chỉ thêm metadata. `text` giữ nguyên cả khoảng trắng đầu/cuối; vị trí từ được hiệu chỉnh tương ứng.
4. Tách từ và tìm mẫu luật chạy song song trong thread, không chặn vòng lặp HTTP. Ollama dùng HTTP bất đồng bộ có thể hủy, thay cho worker đồng bộ chờ 90 giây. Đổi ngôn ngữ/rời trang sẽ hủy request phía client; kết quả đến muộn không ghi đè giao diện.
5. Cache LRU theo câu, ngôn ngữ và phiên bản pipeline, tối đa 256 kết quả/worker. Kết quả hoàn chỉnh: mặc định 300 giây; dự phòng AI lỗi: 5 giây để có thể thử lại khi dịch vụ phục hồi. Cache phần từ điển/luật: 60 giây. Bản sao sâu bảo vệ dữ liệu cache khỏi bị sửa giữa các request. Không lưu câu phân tích vào cơ sở dữ liệu hoặc log nội dung câu.

Cấu hình mới:

```dotenv
GRAMMAR_ANALYSIS_RULES_SECONDS=5
GRAMMAR_ANALYSIS_AI_SECONDS=4
GRAMMAR_ANALYSIS_CACHE_SECONDS=300
```

Ngân sách luật tối đa 5 giây, AI tối đa 8 giây khi cấu hình; client chờ tối đa 15 giây mỗi giai đoạn. Nếu bộ tách từ quá hạn, trả các đoạn nguyên văn và mẫu nhận ra, gắn `rules_limited/rules_timeout`, nói rõ chưa phải danh sách đã tách đầy đủ. Không gọi AI tiếp trong trạng thái này. Câu trên 1.000 ký tự vẫn được phân tích cục bộ nhưng không gửi để dịch qua cửa sổ ngữ cảnh nhỏ; có nhãn hướng dẫn chia câu, không âm thầm cắt đầu vào. API vẫn nhận tối đa 6.000 ký tự.

Log `uvicorn.error.grammar.metrics` ghi các bước `tokenize_dictionary`, `patterns`, `difficulty_and_template`, `ai_generation`, `translation_validation`, `total`, cache hit và trạng thái AI; không ghi câu/nghĩa của người dùng.

## Từ vựng, độ khó và bản dịch

**Tách từ:** dự án không có bộ phân tích hình thái. Bản thử bằng luật khớp khoảng 73,8% đơn vị kỳ vọng nên không dùng nó làm giải pháp chính. Đã bổ sung duy nhất **Janome 0.5.0** vào `backend/requirements.txt`, cài và kiểm tra trong venv. Janome/IPADIC cung cấp ranh giới từ, dạng từ điển, cách đọc và từ loại; nghĩa/cấp độ tiếp tục lấy từ dữ liệu hiện có. Janome không cung cấp nghĩa Việt và không được coi là nguồn nhãn JLPT. Giấy phép/thông báo Janome và IPADIC đi kèm gói đã cài (`METADATA`, `LICENSE.txt`, `NOTICE.txt`).

Mỗi mục trả `term`, `start/end`, `lemma`, `reading`, nguồn cách đọc, từ loại, nghĩa, cấp độ và trạng thái tra từ điển. Mọi lần xuất hiện được giữ lại, kể cả trợ từ/trợ động từ; chỉ bỏ dấu câu/khoảng trắng. Không bịa nghĩa hoặc cấp độ cho từ không có trong dữ liệu. Cách đọc suy ra ngoài từ điển được ghi là ước lượng. Giao diện cho xem tiếp từng 40 mục khi câu dài, hiển thị tổng số; không cắt danh sách trên API.

**Độ khó:** N5=1, N4=2, N3=3, N2=4, N1=5. Lấy cấp khó nhất quan sát được từ từ vựng, kanji và mẫu **luật** nhận ra; điểm `/10 = min(10, 2 × cấp − 1 + min(0,8, số mục sau tách từ /100))`. Không có mục nào biết cấp thì trả `unknown`, không tự gán N5 hay hiển thị 0/10 như một câu dễ. Bảng “Vì sao câu này ở cấp độ này?” liệt kê bằng chứng và số mục chưa biết. Nhãn cộng đồng không phải danh sách JLPT chính thức; câu còn phần chưa biết có thể khó hơn mức đang nhận ra. Nhãn N5/N4/N3 của bộ kiểm thử dùng để phân nhóm câu, không phải chuẩn vàng để ép thuật toán trả đúng nhãn đó.

**Bản dịch:** ưu tiên mẫu câu đã biên tập khi khớp đầy đủ. AI chỉ đề xuất phần bổ sung, không thay nghĩa từ điển hoặc tự chấm cấp độ. Kiểm tra ngôn ngữ, phủ định, mong muốn, nghĩa bắt buộc, số thêm/bị mất, chủ thể tự thêm, đối chiếu gloss từ điển và từ diễn đạt ngoài căn cứ đầu vào. Có kiểm thử để không nhầm `に違いない`/`なければなりません` thành phủ định thông thường, hoặc `冷たい` thành ý “muốn”. Từ đồng nghĩa có thể bị bộ đối chiếu thận trọng giữ lại; giao diện nêu rõ giới hạn này.

Kết quả chưa vượt kiểm tra sẽ không hiển thị thành bản dịch; không ghép nghĩa từng từ thành câu phỏng đoán. Bản dịch được hiển thị có nhãn **“Bản dịch tự động, có thể chưa chính xác”** và mức tin cậy **ước lượng** thấp/vừa/chưa xác minh, không phải xác suất đã hiệu chuẩn. Các kiểm tra này không chứng minh mọi bản dịch đều đúng ngữ nghĩa. Mẫu AI bổ sung cần evidence trong câu, có nhãn “chưa kiểm duyệt” và không dùng để tăng cấp độ.

**Báo dịch sai:** nút gửi câu gốc và đúng bản dịch đang hiển thị tới `/analysis/grammar/report`. Báo cáo gắn với tài khoản từ phiên đăng nhập, không nhận chủ sở hữu từ client; có giới hạn đầu vào và số báo cáo. Báo cáo được xuất cùng dữ liệu cá nhân, xóa theo tài khoản. Không gửi email/tin nhắn cho người khác.

## Bộ 30 câu và kết quả trước/sau

Bộ kiểm thử: `backend/tests/data/grammar_analysis_30.json`, gồm 10 câu N5, 10 N4, 10 N3; câu ngắn/dài, kanji, kana, Latin, phủ định, ý muốn, điều kiện, nghĩa vụ. Có **84 từ/cụm từ kỳ vọng** và **30 mẫu kỳ vọng**. Đây là bộ hồi quy tự biên soạn, chưa phải benchmark độc lập được giáo viên thẩm định.

Lệnh tái chạy từ `backend`:

```powershell
venv/Scripts/python.exe scripts/benchmark_grammar_analysis.py --legacy --output ../tmp/grammar-analysis-before.json
venv/Scripts/python.exe scripts/benchmark_grammar_analysis.py --output ../tmp/grammar-analysis-after.json
```

`--legacy` chỉ dùng đường cũ để đối chiếu trong script, không được API sản phẩm gọi. Ba tình huống được giả lập riêng: offline, object JSON không đúng schema, chờ 120 ms rồi lỗi. Không gọi đây là tốc độ model thật.

| Chỉ tiêu trên 30 câu | Trước | Sau |
|---|---:|---:|
| Trả được khung phân tích khi provider lỗi | 30/30 | 30/30 |
| Từ/cụm kỳ vọng được thể hiện đầy đủ qua các khoảng token | 19/84 (22,62%) | 84/84 (100%) |
| Khớp nguyên một dòng từ/cụm kỳ vọng | 19/84 (22,62%) | 66/84 (78,57%) |
| Mẫu ngữ pháp kỳ vọng được nhận ra | 17/30 (56,67%) | 30/30 (100%) |
| Provider chậm giả lập: thời gian trung bình | 203,15 ms | 108,79 ms |
| Provider chậm giả lập: trung vị / p95 | 250,16 / 262,58 ms | 135,35 / 141,68 ms |

**Cách đọc số liệu:** 100% khoảng token nghĩa là không mất phần của từ/cụm tham chiếu; không có nghĩa 100% nghĩa từ, ranh giới từ hoặc dịch câu đều đúng. Một số cụm tham chiếu như động từ kèm trợ từ/đuôi hoặc từ ghép được Janome tách thành nhiều dòng, nên chỉ tiêu khớp nguyên dòng là 78,57%. Phần chưa có nghĩa vẫn được đánh dấu rõ.

30 câu trong bộ đều chứa cấu trúc mà dự phòng cũ nhận ra nên tỷ lệ trả khung cũ đã là 100%; không dùng số đó để che lỗi. Các câu ngoài mẫu như `こんにちは。`, `猫。`, kana lạ khi provider lỗi được kiểm thử riêng: đường cũ ném lỗi, đường mới giữ được từ/đoạn gốc. Tỷ lệ nhận đúng mẫu ở đây chỉ áp dụng bộ hồi quy trên, không đại diện toàn bộ tiếng Nhật.

Không có AI để chờ, đường cũ trả danh sách thiếu rất nhanh: trung vị offline 0,11 ms; đường mới thêm phân tích đầy đủ có trung vị 2,63 ms. Mean mới 60,45 ms gồm lượt khởi tạo nguội; chi phí khởi tạo khoảng 2,1 giây đã được chuyển sang startup. Trường hợp JSON sai dùng lại cache phần luật có trung vị 0,45 ms. Các con số riêng lẻ này không phải thời gian HTTP trên điện thoại.

### Model và HTTP thật

- Model đang có: **gemma:2b**, không tải model khác.
- Lời nhắc cũ được giới hạn **6 giây trong phép đo**: `こんにちは。` quá hạn sau khoảng 6,70 giây; câu kana về dự định trả JSON sau khoảng 3,83 giây. JSON hợp lệ chưa chứng minh bản dịch đúng. Giới hạn 90 giây/lần × 2 là từ mã cũ, không phải thời gian đã chờ đủ trong phép đo này.
- API đang chạy, sau warm-up: 5 loại câu đều trả HTTP 200, có từ vựng và bảng độ khó trước AI. Lượt đo HTTP ghi phần đầu khoảng **11–79 ms**, AI kết thúc ở khoảng **4,02–4,04 giây** khi quá hạn; dữ liệu cục bộ vẫn còn. Phần khởi tạo không còn nằm ở request đầu sau startup.
- Ở lượt đo trực tiếp hàm trước warm-up, có trường hợp mẫu đã biên tập hoàn tất không cần AI. Nhiều câu khác vẫn chưa có bản dịch đủ căn cứ trong ngân sách 4 giây. Không công bố độ chính xác dịch AI trên 30 câu khi chưa có đầu ra đủ và đánh giá độc lập.
- Đã kiểm tra Latin-only vẫn bị từ chối 422; văn bản Nhật kèm Latin được phân tích. Kiểm tra thư viện qua API vẫn có **34 tài liệu hệ thống**.

Hiện vật đo: `tmp/grammar-analysis-before.json`, `tmp/grammar-analysis-after.json`, `tmp/grammar-analysis-live.json`, `tmp/grammar-analysis-live-api.json`.

## Kiểm tra và dữ liệu

- **107 kiểm thử backend đạt**: pipeline/corpus, transport offline/timeout/404/JSON sai, deadline tách từ, cache, ngôn ngữ, bằng chứng độ khó, mâu thuẫn bản dịch, AI grammar có nguồn, API cũ/nhà cung cấp OpenAI giả lập, báo cáo hai tài khoản, export/xóa dữ liệu. Có kiểm thử migration 0032 chạy hai lần và cascade. Cảnh báo deprecation Pydantic/SQLAlchemy có sẵn.
- **190/190 kiểm thử Expo đạt**; TypeScript, lint, i18n web/Expo đạt. Web ESLint đạt trên file sản phẩm đã sửa. Không tuyên bố lint toàn repo sạch do các lỗi ngoài phạm vi đã ghi ở báo cáo trước.
- Chrome thật với dữ liệu fixture: luật/từ điển hiển thị khi AI còn bị giữ; timeout không xóa kết quả; bảng bằng chứng; cảnh báo nghĩa sai; gửi báo cáo đúng bản dịch; đổi ngôn ngữ không nhận kết quả cũ. vi/en, sáng/tối, 320/390/768/1440 px không tràn ngang. Fixture là kiểm thử luồng giao diện, không phải bằng chứng chất lượng model. Ảnh/kết quả: `tmp/grammar-analysis-ui/`.
- Build web đạt, xuất vào `tmp/grammar-analysis-web-build-final`; còn cảnh báo bundle lớn/Browserslist cũ. Chưa kiểm tra trực tiếp Android/iPhone thật vì môi trường không có thiết bị; renderer/API/kiểm tra kiểu không thay thế bước đó.
- Migration mới **0032**, tiếp sau 0031; có kiểm tra nếu bảng/index đã tồn tại. Đã sao lưu tại `tmp/grammar-report-schema-20261205T034340Z/database.dump`, rồi áp dụng chuỗi 0031 → 0032 trên cơ sở dữ liệu local đang ở 0030. 0031 là migration sẵn có, chỉ bổ sung schema. Tổng 35 tài liệu, toàn bộ trường tài liệu và SHA-256 trước/sau giống nhau (`0458a05794975efb4245bb1a5b23999758cbbee9ae13ee9c4e7060b83d5064eb`). Không nhập/reset/xóa dữ liệu học.

## File thay đổi trong lượt này

- Backend: `app/api/analysis.py`, `app/api/auth.py`, `app/core/config.py`, `app/main.py`, `app/models/schemas.py`, `app/models/database.py`, `app/services/llm_service.py`, `app/services/ollama_service.py`, `app/services/personal_export.py`, `app/data/personal_export_labels.json`, `requirements.txt`, `env.example`.
- Backend mới: `app/services/grammar_pipeline.py`, `alembic/versions/0032_grammar_translation_reports.py`, `scripts/benchmark_grammar_analysis.py`, `tests/test_grammar_pipeline.py`, `tests/data/grammar_analysis_30.json`. Cập nhật kiểm thử cũ `tests/test_grammar_grounded.py`, `tests/test_grammar_analysis_language.py` theo yêu cầu mới: không mong lỗi/từ vựng rỗng hay hai lần gọi AI nữa.
- Web: `src/pages/Grammar.tsx`, `src/services/api.ts`, `src/i18n/locales/vi/common.json`, `src/i18n/locales/en/common.json`; mới `src/components/grammar/AnalysisEvidence.tsx`, `tests/grammar-analysis-browser.mjs`, `tests/fixtures/grammar-analysis-review.html`, `tests/fixtures/grammar-analysis-data.json`.
- **Expo:** `src/screens/GrammarScreen.tsx`, `src/api/phase2.ts`, `src/api/phase2Types.ts`; mới `src/components/grammar/AnalysisEvidence.tsx`, `tests/grammar-analysis.test.ts`. Không thêm thư viện native.
- Báo cáo này. Các script/ảnh/kết quả trong `tmp/` là hiện vật kiểm tra cục bộ.

## Giới hạn còn lại và quyết định tiếp theo

Kho từ vựng SQL local hiện rỗng; nghĩa/cấp được tìm từ các nguồn tĩnh và luật đã có. Nhiều từ có cách đọc/từ loại từ Janome nhưng chưa có nghĩa Việt hoặc nhãn cấp trong dữ liệu. Chúng được giữ và ghi thiếu, không được AI bịa nghĩa. Muốn tăng độ phủ **nghĩa** cần bổ sung nguồn từ vựng đã kiểm duyệt/có giấy phép; lượt này không tự nhập nguồn mới.

Model hiện tại vẫn có thể chậm, sai nghĩa hoặc không hoàn tất JSON trong ngân sách. Đã sửa việc làm hỏng toàn bộ phiên phân tích và chặn những lỗi rõ ràng, chưa thể hứa dịch chính xác mọi câu hay gán cấp như đánh giá của giáo viên. Bộ lọc gloss có thể giữ lại từ đồng nghĩa đúng; mức tin cậy là heuristic, không phải số đo thống kê. Phần AI chưa kiểm duyệt luôn được phân biệt.

Không cần quyết định thêm để dùng bản sửa hiện tại. Nếu muốn cải thiện độ phủ nghĩa và dịch toàn câu hơn nữa, cần chốt nguồn nghĩa Việt và đánh giá model/hardware phù hợp trên bộ câu có bản dịch được giáo viên kiểm duyệt; không đổi model hoặc kéo dài thời gian chờ âm thầm. API local được để chạy phục vụ kiểm tra/sử dụng trên máy, với seed và lịch nhắc tắt ở tiến trình đó; cấu hình `.env` không bị sửa.
