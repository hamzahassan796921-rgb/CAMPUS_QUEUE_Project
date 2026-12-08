namespace CampusQueue.Backend.DataStructures;

/// <summary>
/// Merge sort written by hand for the DSA course.
///
/// Divide and conquer:
///   1. split the list into two halves,
///   2. sort each half recursively,
///   3. merge the two sorted halves into one sorted list.
///
/// Time O(n log n) in every case, extra space O(n). It is STABLE: items that compare
/// equal keep their original order. CampusQueue uses it to rank departments by average
/// waiting time and hours by demand on the statistics dashboard (SRS FR-8.6).
/// </summary>
public static class MergeSort
{
    public static List<T> Sort<T>(IReadOnlyList<T> items, Comparison<T> compare)
    {
        if (items.Count <= 1)
        {
            return new List<T>(items);           // base case: 0 or 1 item is already sorted
        }

        int middle = items.Count / 2;
        List<T> left = Sort(Slice(items, 0, middle), compare);
        List<T> right = Sort(Slice(items, middle, items.Count), compare);
        return Merge(left, right, compare);
    }

    private static List<T> Slice<T>(IReadOnlyList<T> items, int start, int end)
    {
        var part = new List<T>(end - start);
        for (int i = start; i < end; i++) part.Add(items[i]);
        return part;
    }

    private static List<T> Merge<T>(List<T> left, List<T> right, Comparison<T> compare)
    {
        var result = new List<T>(left.Count + right.Count);
        int i = 0, j = 0;
        while (i < left.Count && j < right.Count)
        {
            // "<= 0" takes from the left on ties, which keeps the sort stable
            if (compare(left[i], right[j]) <= 0) result.Add(left[i++]);
            else result.Add(right[j++]);
        }
        while (i < left.Count) result.Add(left[i++]);
        while (j < right.Count) result.Add(right[j++]);
        return result;
    }
}
