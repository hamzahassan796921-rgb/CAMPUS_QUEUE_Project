using System.Net.Sockets;
using System.Text;
using System.Text.Json.Nodes;

namespace CampusQueue.Backend.Services;

/// <summary>A parsed reply from the Python queue server.</summary>
public class QueueReply
{
    public bool Ok { get; init; }
    public JsonObject? Data { get; init; }
    public string Code { get; init; } = "";
    public string Message { get; init; } = "";

    public static QueueReply Unavailable(string why) => new()
    {
        Ok = false,
        Code = "SERVICE_UNAVAILABLE",
        Message = "The queue service is not available right now. Please try again in a moment.",
    };
}

/// <summary>
/// TCP client for the Python queue server (SRS FR-6.1, FR-6.2, Table 3.13).
///
/// For every command it:
///   1. opens a TCP connection to IP:port (TcpClient),
///   2. sends ONE line:      COMMAND|field|field\n   (UTF-8)
///   3. reads bytes until a newline arrives (framing: TCP is a byte stream),
///   4. parses "OK|{json}" or "ERROR|code|message",
///   5. closes the connection.
///
/// If the server is down, slow or the connection breaks, the result is
/// SERVICE_UNAVAILABLE and the website shows a clear message (NFR-8). A failed
/// command that changes the queue is never resent automatically (SRS 2.6.2).
/// </summary>
public class QueueGateway
{
    private readonly string _host;
    private readonly int _port;
    private readonly int _timeoutMs;
    private readonly ILogger<QueueGateway> _log;

    public QueueGateway(string host, int port, int timeoutMs, ILogger<QueueGateway> log)
    {
        _host = host;
        _port = port;
        _timeoutMs = timeoutMs;
        _log = log;
    }

    public async Task<QueueReply> SendAsync(string command, params string[] fields)
    {
        // Fields may not contain the separator or a newline, or they would break the framing.
        foreach (string field in fields)
        {
            if (field.Length == 0 || field.Contains('|') || field.Contains('\n') || field.Contains('\r'))
            {
                return new QueueReply { Ok = false, Code = "INVALID_COMMAND", Message = "The request contained an invalid value." };
            }
        }
        string line = fields.Length == 0 ? command : command + "|" + string.Join("|", fields);

        using var timeout = new CancellationTokenSource(_timeoutMs);
        try
        {
            using var client = new TcpClient();
            await client.ConnectAsync(_host, _port, timeout.Token);
            NetworkStream stream = client.GetStream();

            byte[] request = Encoding.UTF8.GetBytes(line + "\n");
            await stream.WriteAsync(request, timeout.Token);

            // Read until a full line has arrived. One Read may return part of a
            // message, so keep the bytes in a buffer until "\n" is seen.
            var buffer = new List<byte>();
            byte[] chunk = new byte[4096];
            while (!buffer.Contains((byte)'\n'))
            {
                int read = await stream.ReadAsync(chunk, timeout.Token);
                if (read == 0)
                {
                    return QueueReply.Unavailable("server closed the connection");   // disconnected
                }
                buffer.AddRange(chunk.AsSpan(0, read).ToArray());
            }
            int end = buffer.IndexOf((byte)'\n');
            string reply = Encoding.UTF8.GetString(buffer.GetRange(0, end).ToArray()).TrimEnd('\r');
            return Parse(reply);
        }
        catch (Exception error) when (error is SocketException or IOException or OperationCanceledException)
        {
            _log.LogWarning("Queue server unreachable at {Host}:{Port} for '{Command}': {Error}",
                _host, _port, command, error.Message);
            return QueueReply.Unavailable(error.Message);
        }
    }

    private static QueueReply Parse(string reply)
    {
        if (reply.StartsWith("OK|"))
        {
            var data = JsonNode.Parse(reply[3..]) as JsonObject;
            return new QueueReply { Ok = true, Data = data ?? new JsonObject() };
        }
        // ERROR|code|message  (the message may not contain "|", so split into at most 3 parts)
        string[] parts = reply.Split('|', 3);
        if (parts.Length == 3 && parts[0] == "ERROR")
        {
            return new QueueReply { Ok = false, Code = parts[1], Message = parts[2] };
        }
        return new QueueReply { Ok = false, Code = "INVALID_COMMAND", Message = "The queue server sent an unexpected reply." };
    }
}
