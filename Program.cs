using System.Data;
using System.Globalization;
using System.Net;
using System.Net.Sockets;
using System.Text.Encodings.Web;
using System.Text.Json;
using JettStudyTool.Data;

/// <summary>错题本里的字连续答对这么多次后自动移出。</summary>
const int RequiredStreak = 3;

var builder = WebApplication.CreateBuilder(args);

builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping;
});
builder.Services.AddSingleton<AppDb>();

var app = builder.Build();

app.Services.GetRequiredService<AppDb>().Initialize();

app.UseDefaultFiles();
app.UseStaticFiles();

app.MapGet("/api/learners", (AppDb db) =>
{
    using var connection = db.Open();
    using var command = connection.CreateCommand();
    command.CommandText = "SELECT id, name FROM learners ORDER BY id";
    using var reader = command.ExecuteReader();
    var learners = new List<Learner>();
    while (reader.Read())
    {
        learners.Add(new Learner(reader.GetInt64(0), reader.GetString(1)));
    }
    return Results.Ok(learners);
});

app.MapPost("/api/learners", (LearnerRequest request, AppDb db) =>
{
    var name = request.Name?.Trim();
    if (string.IsNullOrEmpty(name))
    {
        return Results.BadRequest(new { message = "名字不能为空" });
    }

    using var connection = db.Open();
    using var command = connection.CreateCommand();
    command.CommandText = "INSERT INTO learners (name, created_at) VALUES ($name, $now); SELECT last_insert_rowid();";
    command.Parameters.AddWithValue("$name", name);
    command.Parameters.AddWithValue("$now", DateTime.UtcNow.ToString("o"));
    var id = (long)command.ExecuteScalar()!;
    return Results.Created($"/api/learners/{id}", new Learner(id, name));
});

app.MapGet("/api/books", (long? learnerId, AppDb db) =>
{
    using var connection = db.Open();
    using var command = connection.CreateCommand();
    command.CommandText = """
        SELECT b.id, b.title,
            count(DISTINCT l.id) AS lesson_count,
            count(DISTINCT c.char) AS char_count,
            count(DISTINCT CASE WHEN c.level = 'write' THEN c.char END) AS write_count,
            count(DISTINCT CASE WHEN s.status = 'learned' THEN c.char END) AS known_count
        FROM books b
        LEFT JOIN lessons l ON l.book_id = b.id
        LEFT JOIN lesson_chars c ON c.lesson_id = l.id
        LEFT JOIN char_status s ON s.char = c.char AND s.learner_id = $learnerId
        GROUP BY b.id
        ORDER BY b.sort_order
        """;
    command.Parameters.AddWithValue("$learnerId", (object?)learnerId ?? DBNull.Value);
    using var reader = command.ExecuteReader();
    var books = new List<BookSummary>();
    while (reader.Read())
    {
        books.Add(new BookSummary(
            reader.GetString(0),
            reader.GetString(1),
            reader.GetInt32(3),
            reader.GetInt32(4),
            reader.GetInt32(5)));
    }
    return Results.Ok(books);
});

app.MapGet("/api/books/{bookId}", (string bookId, long? learnerId, AppDb db) =>
{
    using var connection = db.Open();
    string? title;
    using (var titleCommand = connection.CreateCommand())
    {
        titleCommand.CommandText = "SELECT title FROM books WHERE id = $bookId";
        titleCommand.Parameters.AddWithValue("$bookId", bookId);
        title = titleCommand.ExecuteScalar() as string;
    }
    if (title is null)
    {
        return Results.NotFound(new { message = "没有这一册课本" });
    }

    using var command = connection.CreateCommand();
    command.CommandText = """
        SELECT l.unit_title, l.id, l.title, c.char, c.level, ch.pinyin_override, s.status,
            COALESCE(s.can_write, 0)
        FROM lessons l
        JOIN lesson_chars c ON c.lesson_id = l.id
        JOIN chars ch ON ch.char = c.char
        LEFT JOIN char_status s ON s.char = c.char AND s.learner_id = $learnerId
        WHERE l.book_id = $bookId
        ORDER BY l.sort_order, c.sort_order
        """;
    command.Parameters.AddWithValue("$bookId", bookId);
    command.Parameters.AddWithValue("$learnerId", (object?)learnerId ?? DBNull.Value);
    using var reader = command.ExecuteReader();

    var units = new List<Unit>();
    var allChars = new Dictionary<string, CharEntry>();
    while (reader.Read())
    {
        var row = new CharEntry(reader.GetString(3), reader.GetString(4),
            reader.IsDBNull(5) ? null : reader.GetString(5), !reader.IsDBNull(6) && reader.GetString(6) == "learned",
            reader.GetInt32(7) == 1);

        if (units.Count == 0 || units[^1].Title != reader.GetString(0))
        {
            units.Add(new Unit(reader.GetString(0), []));
        }
        var lessons = units[^1].Lessons;
        if (lessons.Count == 0 || lessons[^1].Id != reader.GetString(1))
        {
            lessons.Add(new Lesson(reader.GetString(1), reader.GetString(2), []));
        }
        lessons[^1].Chars.Add(row);

        // 整册汇总时，同一个字出现在多课里只算一次，“会写”优先于“认读”
        if (!allChars.TryGetValue(row.Char, out var existing))
        {
            allChars[row.Char] = row;
        }
        else if (row.Level == "write" && existing.Level != "write")
        {
            allChars[row.Char] = row with { Level = "write" };
        }
    }

    return Results.Ok(new BookDetail(bookId, title, units, [.. allChars.Values]));
});

app.MapGet("/api/chars/{char}", (string @char, long? learnerId, AppDb db) =>
{
    if (@char.Length != 1)
    {
        return Results.BadRequest(new { message = "一次只能查一个字" });
    }

    using var connection = db.Open();
    using var command = connection.CreateCommand();
    command.CommandText = """
        SELECT c.pinyin_override, c.sentences, s.status, w.correct_streak, c.words,
            COALESCE(s.study_count, 0), COALESCE(s.can_write, 0),
            (SELECT max(g.studied_at) FROM study_log g WHERE g.char = c.char AND g.learner_id = $learnerId)
        FROM chars c
        LEFT JOIN char_status s ON s.char = c.char AND s.learner_id = $learnerId
        LEFT JOIN wrong_book w ON w.char = c.char AND w.learner_id = $learnerId
        WHERE c.char = $char
        """;
    command.Parameters.AddWithValue("$char", @char);
    command.Parameters.AddWithValue("$learnerId", (object?)learnerId ?? DBNull.Value);
    using var reader = command.ExecuteReader();
    if (!reader.Read())
    {
        return Results.NotFound(new { message = "生字表里没有这个字" });
    }

    var pinyin = reader.IsDBNull(0) ? null : reader.GetString(0);
    var sentences = JsonSerializer.Deserialize<string[]>(reader.GetString(1)) ?? [];
    var inWrongBook = !reader.IsDBNull(3);
    var correctStreak = inWrongBook ? reader.GetInt32(3) : 0;
    var words = JsonSerializer.Deserialize<string[]>(reader.GetString(4)) ?? [];
    var studyCount = reader.GetInt32(5);
    var written = reader.GetInt32(6) == 1;
    var lastStudiedAt = reader.IsDBNull(7) ? null : reader.GetString(7);
    // 数据库里 status 是 learned 表示已经会读（界面上叫“会读”）；以前的“学习中”启动时已经改成了 new
    var known = !reader.IsDBNull(2) && reader.GetString(2) == "learned";
    return Results.Ok(new CharDetail(@char, pinyin, sentences, known, written, inWrongBook, correctStreak, words, studyCount, lastStudiedAt));
});

// 学习记录：在字卡上停留满一定时间后记一条，停留过程中和离开字卡时再补记时长。
// 同一个孩子、同一个字、同一个开始时间的记录只有一条，重复提交只更新时长。
app.MapPut("/api/learners/{learnerId}/study", (long learnerId, StudyRequest request, AppDb db) =>
{
    // 一次学习最长记 4 小时，防止页面一直开着把时间记得离谱
    const int MaxSeconds = 4 * 60 * 60;
    if (request.Char?.Length != 1)
    {
        return Results.BadRequest(new { message = "一次只能记录一个字" });
    }
    if (!DateTimeOffset.TryParse(request.StartedAt, CultureInfo.InvariantCulture, DateTimeStyles.None, out var startedAt))
    {
        return Results.BadRequest(new { message = "学习开始时间不正确" });
    }
    var studiedAt = startedAt.UtcDateTime.ToString("o");
    var seconds = Math.Clamp(request.Seconds, 0, MaxSeconds);
    var now = DateTime.UtcNow.ToString("o");

    using var connection = db.Open();
    using var transaction = connection.BeginTransaction();

    bool exists;
    using (var query = connection.CreateCommand())
    {
        query.Transaction = transaction;
        query.CommandText = "SELECT 1 FROM study_log WHERE learner_id = $learnerId AND char = $char AND studied_at = $at";
        query.Parameters.AddWithValue("$learnerId", learnerId);
        query.Parameters.AddWithValue("$char", request.Char);
        query.Parameters.AddWithValue("$at", studiedAt);
        exists = query.ExecuteScalar() is not null;
    }

    if (exists)
    {
        using var update = connection.CreateCommand();
        update.Transaction = transaction;
        update.CommandText = "UPDATE study_log SET seconds = max(seconds, $seconds) WHERE learner_id = $learnerId AND char = $char AND studied_at = $at";
        update.Parameters.AddWithValue("$seconds", seconds);
        update.Parameters.AddWithValue("$learnerId", learnerId);
        update.Parameters.AddWithValue("$char", request.Char);
        update.Parameters.AddWithValue("$at", studiedAt);
        update.ExecuteNonQuery();
    }
    else
    {
        using var insert = connection.CreateCommand();
        insert.Transaction = transaction;
        // 生字表里没有这个字时，下面这句不会插入任何行
        insert.CommandText = """
            INSERT OR IGNORE INTO char_status (learner_id, char, status, updated_at, study_count)
            SELECT $learnerId, char, 'new', $now, 0 FROM chars WHERE char = $char
            """;
        insert.Parameters.AddWithValue("$learnerId", learnerId);
        insert.Parameters.AddWithValue("$char", request.Char);
        insert.Parameters.AddWithValue("$now", now);
        insert.ExecuteNonQuery();

        insert.Parameters.Clear();
        insert.CommandText = """
            INSERT INTO study_log (learner_id, char, studied_at, seconds)
            SELECT $learnerId, char, $at, $seconds FROM chars WHERE char = $char
            """;
        insert.Parameters.AddWithValue("$learnerId", learnerId);
        insert.Parameters.AddWithValue("$char", request.Char);
        insert.Parameters.AddWithValue("$at", studiedAt);
        insert.Parameters.AddWithValue("$seconds", seconds);
        if (insert.ExecuteNonQuery() == 0)
        {
            return Results.NotFound(new { message = "生字表里没有这个字" });
        }

        insert.Parameters.Clear();
        insert.CommandText = "UPDATE char_status SET study_count = study_count + 1, updated_at = $now WHERE learner_id = $learnerId AND char = $char";
        insert.Parameters.AddWithValue("$now", now);
        insert.Parameters.AddWithValue("$learnerId", learnerId);
        insert.Parameters.AddWithValue("$char", request.Char);
        insert.ExecuteNonQuery();
    }

    long studyCount;
    using (var count = connection.CreateCommand())
    {
        count.Transaction = transaction;
        count.CommandText = "SELECT COALESCE((SELECT study_count FROM char_status WHERE learner_id = $learnerId AND char = $char), 0)";
        count.Parameters.AddWithValue("$learnerId", learnerId);
        count.Parameters.AddWithValue("$char", request.Char);
        studyCount = (long)count.ExecuteScalar()!;
    }

    transaction.Commit();
    return Results.Ok(new StudyResult(request.Char, (int)studyCount, studiedAt));
});

// 某个孩子最近的学习记录，新的在前
app.MapGet("/api/learners/{learnerId}/study-logs", (long learnerId, AppDb db) =>
{
    using var connection = db.Open();
    using var command = connection.CreateCommand();
    command.CommandText = """
        SELECT char, studied_at, seconds FROM study_log
        WHERE learner_id = $learnerId
        ORDER BY studied_at DESC, id DESC
        LIMIT 500
        """;
    command.Parameters.AddWithValue("$learnerId", learnerId);
    using var reader = command.ExecuteReader();
    var logs = new List<StudyLog>();
    while (reader.Read())
    {
        logs.Add(new StudyLog(reader.GetString(0), reader.GetString(1), reader.GetInt32(2)));
    }
    return Results.Ok(logs);
});

// 保存一次任务执行情况：同一个孩子、同一个开始时间只有一条，重复上报只更新，保证幂等。
// 这是任务自己的执行档案，和 study_log（逐字学习记录）分开存。
app.MapPut("/api/learners/{learnerId}/task-runs", (long learnerId, TaskRunRequest request, AppDb db) =>
{
    const int MaxSeconds = 4 * 60 * 60;
    if (string.IsNullOrWhiteSpace(request.SessionKey))
    {
        return Results.BadRequest(new { message = "缺少任务标识" });
    }
    if (!DateTimeOffset.TryParse(request.StartedAt, CultureInfo.InvariantCulture, DateTimeStyles.None, out var startedAt))
    {
        return Results.BadRequest(new { message = "任务开始时间不正确" });
    }
    if (!DateTimeOffset.TryParse(request.FinishedAt, CultureInfo.InvariantCulture, DateTimeStyles.None, out var finishedAt))
    {
        return Results.BadRequest(new { message = "任务结束时间不正确" });
    }
    if (request.Detail is null)
    {
        return Results.BadRequest(new { message = "缺少逐字明细" });
    }

    var started = startedAt.UtcDateTime.ToString("o");
    var finished = finishedAt.UtcDateTime.ToString("o");
    var target = Math.Clamp(request.TargetSeconds, 0, MaxSeconds);
    var elapsed = Math.Clamp(request.ElapsedSeconds, 0, MaxSeconds);
    var completion = Math.Clamp(request.Completion, 0, 100);
    var status = request.Status == "stopped" ? "stopped" : "completed";
    var detail = JsonSerializer.Serialize(request.Detail.Select(item =>
        new TaskRunChar(item.Char, item.Level, Math.Clamp(item.Seconds, 0, MaxSeconds), Math.Max(0, item.StudyCount))));

    using var connection = db.Open();
    using var command = connection.CreateCommand();
    command.CommandText = """
        INSERT INTO task_runs
            (learner_id, session_key, started_at, finished_at, target_seconds, elapsed_seconds,
             char_count, studied_count, counted_count, completion, status, detail)
        VALUES
            ($learnerId, $key, $started, $finished, $target, $elapsed,
             $charCount, $studiedCount, $countedCount, $completion, $status, $detail)
        ON CONFLICT (learner_id, session_key) DO UPDATE SET
            finished_at = excluded.finished_at,
            target_seconds = excluded.target_seconds,
            elapsed_seconds = excluded.elapsed_seconds,
            char_count = excluded.char_count,
            studied_count = excluded.studied_count,
            counted_count = excluded.counted_count,
            completion = excluded.completion,
            status = excluded.status,
            detail = excluded.detail
        """;
    command.Parameters.AddWithValue("$learnerId", learnerId);
    command.Parameters.AddWithValue("$key", request.SessionKey);
    command.Parameters.AddWithValue("$started", started);
    command.Parameters.AddWithValue("$finished", finished);
    command.Parameters.AddWithValue("$target", target);
    command.Parameters.AddWithValue("$elapsed", elapsed);
    command.Parameters.AddWithValue("$charCount", Math.Max(0, request.CharCount));
    command.Parameters.AddWithValue("$studiedCount", Math.Max(0, request.StudiedCount));
    command.Parameters.AddWithValue("$countedCount", Math.Max(0, request.CountedCount));
    command.Parameters.AddWithValue("$completion", completion);
    command.Parameters.AddWithValue("$status", status);
    command.Parameters.AddWithValue("$detail", detail);
    command.ExecuteNonQuery();

    return Results.Ok(new { ok = true, sessionKey = request.SessionKey });
});

// 某个孩子最近的任务执行情况，新的在前
app.MapGet("/api/learners/{learnerId}/task-runs", (long learnerId, AppDb db) =>
{
    using var connection = db.Open();
    using var command = connection.CreateCommand();
    command.CommandText = """
        SELECT id, session_key, started_at, finished_at, target_seconds, elapsed_seconds,
               char_count, studied_count, counted_count, completion, status, detail
        FROM task_runs WHERE learner_id = $learnerId
        ORDER BY started_at DESC, id DESC
        LIMIT 100
        """;
    command.Parameters.AddWithValue("$learnerId", learnerId);
    using var reader = command.ExecuteReader();
    var runs = new List<TaskRun>();
    while (reader.Read())
    {
        var detail = JsonSerializer.Deserialize<TaskRunChar[]>(reader.GetString(11)) ?? [];
        runs.Add(new TaskRun(
            reader.GetInt64(0), reader.GetString(1), reader.GetString(2), reader.GetString(3),
            reader.GetInt32(4), reader.GetInt32(5), reader.GetInt32(6), reader.GetInt32(7),
            reader.GetInt32(8), reader.GetInt32(9), reader.GetString(10), detail));
    }
    return Results.Ok(runs);
});

app.MapPost("/api/learners/{learnerId}/answers", (long learnerId, AnswerRequest request, AppDb db) =>
{
    if (request.Char.Length != 1)
    {
        return Results.BadRequest(new { message = "一次只能记录一个字" });
    }

    var now = DateTime.UtcNow.ToString("o");
    using var connection = db.Open();
    using var transaction = connection.BeginTransaction();

    bool inWrongBook;
    int correctStreak;
    if (request.Correct)
    {
        // 连续答对 3 次就移出错题本；不在错题本里的字不用处理
        int? previousStreak = null;
        using (var query = connection.CreateCommand())
        {
            query.Transaction = transaction;
            query.CommandText = "SELECT correct_streak FROM wrong_book WHERE learner_id = $learnerId AND char = $char";
            query.Parameters.AddWithValue("$learnerId", learnerId);
            query.Parameters.AddWithValue("$char", request.Char);
            if (query.ExecuteScalar() is { } value)
            {
                previousStreak = (int)(long)value;
            }
        }

        if (previousStreak is null)
        {
            inWrongBook = false;
            correctStreak = 0;
        }
        else
        {
            correctStreak = previousStreak.Value + 1;
            inWrongBook = correctStreak < RequiredStreak;
            using var update = connection.CreateCommand();
            update.Transaction = transaction;
            update.Parameters.AddWithValue("$learnerId", learnerId);
            update.Parameters.AddWithValue("$char", request.Char);
            if (inWrongBook)
            {
                update.CommandText = "UPDATE wrong_book SET correct_streak = $streak WHERE learner_id = $learnerId AND char = $char";
                update.Parameters.AddWithValue("$streak", correctStreak);
            }
            else
            {
                update.CommandText = "DELETE FROM wrong_book WHERE learner_id = $learnerId AND char = $char";
                correctStreak = 0;
            }
            update.ExecuteNonQuery();
        }
    }
    else
    {
        using var upsert = connection.CreateCommand();
        upsert.Transaction = transaction;
        upsert.CommandText = """
            INSERT INTO wrong_book (learner_id, char, wrong_count, correct_streak, last_wrong_at)
            VALUES ($learnerId, $char, 1, 0, $now)
            ON CONFLICT (learner_id, char)
            DO UPDATE SET wrong_count = wrong_count + 1, correct_streak = 0, last_wrong_at = $now
            """;
        upsert.Parameters.AddWithValue("$learnerId", learnerId);
        upsert.Parameters.AddWithValue("$char", request.Char);
        upsert.Parameters.AddWithValue("$now", now);
        upsert.ExecuteNonQuery();
        inWrongBook = true;
        correctStreak = 0;
    }

    transaction.Commit();
    return Results.Ok(new AnswerResult(request.Char, inWrongBook, correctStreak));
});

// 错题本：测验里答错的字自动收进来，也可以在字卡上手动加入
app.MapGet("/api/wrongbook", (long? learnerId, AppDb db) =>
{
    if (learnerId is null)
    {
        return Results.BadRequest(new { message = "请先选择一个孩子" });
    }

    using var connection = db.Open();
    Dictionary<string, List<WrongLesson>> lessons;
    using (var command = connection.CreateCommand())
    {
        command.CommandText = """
            SELECT lc.char, b.title, l.title
            FROM lesson_chars lc
            JOIN lessons l ON l.id = lc.lesson_id
            JOIN books b ON b.id = l.book_id
            ORDER BY l.sort_order
            """;
        using var reader = command.ExecuteReader();
        lessons = [];
        while (reader.Read())
        {
            var key = reader.GetString(0);
            if (!lessons.TryGetValue(key, out var list))
            {
                list = [];
                lessons[key] = list;
            }
            list.Add(new WrongLesson(reader.GetString(1), reader.GetString(2)));
        }
    }

    List<WrongEntry> entries;
    using (var command = connection.CreateCommand())
    {
        command.CommandText = """
            SELECT w.char, ch.pinyin_override, w.wrong_count, w.correct_streak, w.last_wrong_at,
                max(c.level) = 'write'
            FROM wrong_book w
            JOIN chars ch ON ch.char = w.char
            LEFT JOIN lesson_chars c ON c.char = w.char
            WHERE w.learner_id = $learnerId
            GROUP BY w.char
            ORDER BY w.last_wrong_at DESC, w.char
            """;
        command.Parameters.AddWithValue("$learnerId", learnerId);
        using var reader = command.ExecuteReader();
        entries = [];
        while (reader.Read())
        {
            var key = reader.GetString(0);
            entries.Add(new WrongEntry(
                key,
                reader.IsDBNull(1) ? null : reader.GetString(1),
                reader.GetInt32(2),
                reader.GetInt32(3),
                reader.GetString(4),
                reader.GetInt32(5) == 1 ? "write" : "recognize",
                lessons.TryGetValue(key, out var list) ? [.. list.Distinct()] : []));
        }
    }
    return Results.Ok(entries);
});

app.MapPut("/api/learners/{learnerId}/wrongbook/{char}", (long learnerId, string @char, AppDb db) =>
{
    if (@char.Length != 1)
    {
        return Results.BadRequest(new { message = "一次只能添加一个字" });
    }

    using var connection = db.Open();
    using var command = connection.CreateCommand();
    command.CommandText = """
        INSERT INTO wrong_book (learner_id, char, wrong_count, correct_streak, last_wrong_at)
        SELECT $learnerId, char, 0, 0, $now FROM chars WHERE char = $char
        ON CONFLICT (learner_id, char)
        DO UPDATE SET correct_streak = 0, last_wrong_at = $now
        """;
    command.Parameters.AddWithValue("$learnerId", learnerId);
    command.Parameters.AddWithValue("$char", @char);
    command.Parameters.AddWithValue("$now", DateTime.UtcNow.ToString("o"));
    if (command.ExecuteNonQuery() == 0)
    {
        return Results.NotFound(new { message = "生字表里没有这个字" });
    }
    return Results.Ok(new { @char, inWrongBook = true, correctStreak = 0 });
});

app.MapDelete("/api/learners/{learnerId}/wrongbook/{char}", (long learnerId, string @char, AppDb db) =>
{
    using var connection = db.Open();
    using var command = connection.CreateCommand();
    command.CommandText = "DELETE FROM wrong_book WHERE learner_id = $learnerId AND char = $char";
    command.Parameters.AddWithValue("$learnerId", learnerId);
    command.Parameters.AddWithValue("$char", @char);
    command.ExecuteNonQuery();
    return Results.Ok(new { @char, inWrongBook = false, correctStreak = 0 });
});

// 按 data/characters.json 重新导入课本和生字
app.MapPost("/api/textbook/import", (AppDb db) =>
{
    try
    {
        return Results.Ok(db.ImportTextbook());
    }
    catch (FileNotFoundException)
    {
        return Results.BadRequest(new { message = "找不到 data/characters.json" });
    }
});

app.MapPut("/api/chars/{char}", (string @char, CharEdit edit, AppDb db) =>
{
    if (@char.Length != 1)
    {
        return Results.BadRequest(new { message = "一次只能改一个字" });
    }

    var sentences = (edit.Sentences ?? [])
        .Select(sentence => sentence.Trim())
        .Where(sentence => sentence.Length > 0)
        .ToArray();
    var pinyin = string.IsNullOrWhiteSpace(edit.Pinyin) ? null : edit.Pinyin.Trim();
    // 词语是含这个字的 2 到 6 个字的短语，最多 8 个
    var words = (edit.Words ?? [])
        .Select(word => word.Trim())
        .Where(word => word.Length >= 2 && word.Length <= 6 && word.Contains(@char))
        .Distinct()
        .Take(8)
        .ToArray();

    using var connection = db.Open();
    using var command = connection.CreateCommand();
    command.CommandText = "UPDATE chars SET pinyin_override = $pinyin, sentences = $sentences, words = $words WHERE char = $char";
    command.Parameters.AddWithValue("$pinyin", (object?)pinyin ?? DBNull.Value);
    command.Parameters.AddWithValue("$sentences", JsonSerializer.Serialize(sentences));
    command.Parameters.AddWithValue("$words", JsonSerializer.Serialize(words));
    command.Parameters.AddWithValue("$char", @char);
    if (command.ExecuteNonQuery() == 0)
    {
        return Results.NotFound(new { message = "生字表里没有这个字" });
    }
    return Results.Ok(new { @char, pinyin, sentences, words });
});

app.MapPut("/api/learners/{learnerId}/chars/{char}", (long learnerId, string @char, MarkRequest request, AppDb db) =>
{
    if (@char.Length != 1 || (request.Known is null && request.Written is null))
    {
        return Results.BadRequest(new { message = "请求参数不正确" });
    }

    // 数据库里 status = 'learned' 表示“会读”，can_write = 1 表示“会写”，两项互不联动
    var now = DateTime.UtcNow.ToString("o");
    using var connection = db.Open();
    using var command = connection.CreateCommand();
    command.CommandText = """
        INSERT INTO char_status (learner_id, char, status, updated_at, can_write)
        SELECT $learnerId, char, $status, $now, $written FROM chars WHERE char = $char
        ON CONFLICT (learner_id, char)
        DO UPDATE SET
            status = CASE WHEN $hasKnown = 1 THEN $status ELSE char_status.status END,
            can_write = CASE WHEN $hasWritten = 1 THEN $written ELSE char_status.can_write END,
            updated_at = $now
        """;
    command.Parameters.AddWithValue("$learnerId", learnerId);
    command.Parameters.AddWithValue("$char", @char);
    command.Parameters.AddWithValue("$status", request.Known == true ? "learned" : "new");
    command.Parameters.AddWithValue("$written", request.Written == true ? 1 : 0);
    command.Parameters.AddWithValue("$hasKnown", request.Known is null ? 0 : 1);
    command.Parameters.AddWithValue("$hasWritten", request.Written is null ? 0 : 1);
    command.Parameters.AddWithValue("$now", now);
    if (command.ExecuteNonQuery() == 0)
    {
        return Results.NotFound(new { message = "生字表里没有这个字" });
    }

    string status;
    int written;
    using (var query = connection.CreateCommand())
    {
        query.CommandText = "SELECT status, can_write FROM char_status WHERE learner_id = $learnerId AND char = $char";
        query.Parameters.AddWithValue("$learnerId", learnerId);
        query.Parameters.AddWithValue("$char", @char);
        using var reader = query.ExecuteReader();
        reader.Read();
        status = reader.GetString(0);
        written = reader.GetInt32(1);
    }
    return Results.Ok(new { known = status == "learned", written = written == 1 });
});

// 笔顺数据优先读 data/hanzi 里的缓存，没有时从前端依赖包里复制一份，这样新加的生字不用额外操作。
app.MapGet("/api/hanzi/{char}.json", async (string @char, AppDb db) =>
{
    if (@char.Length != 1 || !char.IsLetter(@char, 0))
    {
        return Results.BadRequest(new { message = "请求参数不正确" });
    }

    var cacheDir = Path.Combine(db.DataDir, "hanzi");
    var cachedPath = Path.Combine(cacheDir, $"{@char}.json");
    if (!File.Exists(cachedPath))
    {
        var sourcePath = Path.Combine(db.DataDir, "..", "frontend", "node_modules", "hanzi-writer-data", $"{@char}.json");
        if (!File.Exists(sourcePath))
        {
            return Results.NotFound(new { message = "这个字暂时没有笔顺数据" });
        }
        Directory.CreateDirectory(cacheDir);
        File.Copy(sourcePath, cachedPath);
    }

    return Results.Text(await File.ReadAllTextAsync(cachedPath), "application/json");
});

app.MapGet("/api/meta", (AppDb db) =>
{
    var stats = db.ReadStats();
    return Results.Ok(new
    {
        verified = db.IsVerified,        sourceChanged = db.SourceChanged,
        bookCount = stats.BookCount,
        charCount = stats.CharCount,
        writeCount = stats.WriteCount,
    });
});

app.MapGet("/api/network", () =>
{
    var addresses = Dns.GetHostEntry(Dns.GetHostName())
        .AddressList
        .Where(address => address.AddressFamily == AddressFamily.InterNetwork)
        .Select(address => address.ToString())
        .Distinct()
        .ToArray();
    return Results.Ok(new { addresses });
});

app.Run();

record Learner(long Id, string Name);
record LearnerRequest(string? Name);
record CharDetail(string Char, string? Pinyin, string[] Sentences, bool Known, bool Written, bool InWrongBook, int CorrectStreak, string[] Words, int StudyCount, string? LastStudiedAt);
record StudyRequest(string? Char, string? StartedAt, int Seconds);
record StudyResult(string Char, int StudyCount, string LastStudiedAt);
record StudyLog(string Char, string StudiedAt, int Seconds);
record TaskRunChar(string Char, string Level, int Seconds, int StudyCount);
record TaskRunRequest(
    string SessionKey, string StartedAt, string FinishedAt,
    int TargetSeconds, int ElapsedSeconds, int CharCount, int StudiedCount, int CountedCount,
    int Completion, string Status, TaskRunChar[]? Detail);
record TaskRun(
    long Id, string SessionKey, string StartedAt, string FinishedAt,
    int TargetSeconds, int ElapsedSeconds, int CharCount, int StudiedCount, int CountedCount,
    int Completion, string Status, TaskRunChar[] Detail);
record AnswerRequest(string Char, bool Correct);
record AnswerResult(string Char, bool InWrongBook, int CorrectStreak);
record WrongLesson(string BookTitle, string LessonTitle);
record WrongEntry(string Char, string? Pinyin, int WrongCount, int CorrectStreak, string LastWrongAt, string Level, WrongLesson[] Lessons);
record BookSummary(string Id, string Title, int CharCount, int WriteCount, int KnownCount);
record Unit(string Title, List<Lesson> Lessons);
record Lesson(string Id, string Title, List<CharEntry> Chars);
record CharEntry(string Char, string Level, string? Pinyin, bool Known, bool Written);
record BookDetail(string Id, string Title, List<Unit> Units, CharEntry[] AllChars);
record CharEdit(string? Pinyin, string[]? Sentences, string[]? Words);
record MarkRequest(bool? Known, bool? Written);
