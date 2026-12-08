namespace CampusQueue.Backend.DataStructures;

/// <summary>
/// A hash table (hash map) written by hand for the DSA course.
///
/// - Keys are strings and are compared without case, so "Ali" and "ali" are the same key.
/// - Collisions are handled with SEPARATE CHAINING: every bucket holds a singly linked list.
/// - When the load factor (count / buckets) goes above 0.75 the table doubles its size
///   and every entry is re-hashed into the new buckets.
///
/// Average cost: Put, TryGet and ContainsKey are O(1). Worst case (all keys in one bucket) is O(n).
/// CampusQueue uses it to find accounts by username, registration number and account id
/// without scanning the whole account list (SRS Table 3.15: "account lookup").
/// </summary>
public class HashTable<TValue>
{
    private class Node
    {
        public string Key;
        public TValue Value;
        public Node? Next;

        public Node(string key, TValue value, Node? next)
        {
            Key = key;
            Value = value;
            Next = next;
        }
    }

    private Node?[] _buckets;
    private const double MaxLoadFactor = 0.75;

    public int Count { get; private set; }

    public HashTable(int capacity = 16)
    {
        _buckets = new Node?[Math.Max(4, capacity)];
    }

    /// <summary>Polynomial rolling hash: h = h * 31 + character (lower-case).</summary>
    private static int Hash(string key, int bucketCount)
    {
        unchecked
        {
            int h = 17;
            foreach (char c in key)
            {
                h = h * 31 + char.ToLowerInvariant(c);
            }
            return (h & 0x7FFFFFFF) % bucketCount;   // make it positive, then fit it into the array
        }
    }

    private static bool SameKey(string a, string b) =>
        string.Equals(a, b, StringComparison.OrdinalIgnoreCase);

    /// <summary>Adds a key or replaces the value of an existing key.</summary>
    public void Put(string key, TValue value)
    {
        int index = Hash(key, _buckets.Length);
        for (Node? node = _buckets[index]; node != null; node = node.Next)
        {
            if (SameKey(node.Key, key))
            {
                node.Value = value;      // key already exists: update it
                return;
            }
        }
        _buckets[index] = new Node(key, value, _buckets[index]);   // insert at the head of the chain
        Count++;
        if ((double)Count / _buckets.Length > MaxLoadFactor)
        {
            Resize(_buckets.Length * 2);
        }
    }

    public bool TryGet(string key, out TValue value)
    {
        int index = Hash(key, _buckets.Length);
        for (Node? node = _buckets[index]; node != null; node = node.Next)
        {
            if (SameKey(node.Key, key))
            {
                value = node.Value;
                return true;
            }
        }
        value = default!;
        return false;
    }

    public bool ContainsKey(string key) => TryGet(key, out _);

    public bool Remove(string key)
    {
        int index = Hash(key, _buckets.Length);
        Node? previous = null;
        for (Node? node = _buckets[index]; node != null; previous = node, node = node.Next)
        {
            if (SameKey(node.Key, key))
            {
                if (previous == null) _buckets[index] = node.Next;
                else previous.Next = node.Next;
                Count--;
                return true;
            }
        }
        return false;
    }

    private void Resize(int newSize)
    {
        Node?[] old = _buckets;
        _buckets = new Node?[newSize];
        Count = 0;
        foreach (Node? head in old)
        {
            for (Node? node = head; node != null; node = node.Next)
            {
                Put(node.Key, node.Value);
            }
        }
    }

    /// <summary>Longest chain length: handy for showing how well the hash spreads keys.</summary>
    public int LongestChain()
    {
        int longest = 0;
        foreach (Node? head in _buckets)
        {
            int length = 0;
            for (Node? node = head; node != null; node = node.Next) length++;
            longest = Math.Max(longest, length);
        }
        return longest;
    }

    public int BucketCount => _buckets.Length;
}
