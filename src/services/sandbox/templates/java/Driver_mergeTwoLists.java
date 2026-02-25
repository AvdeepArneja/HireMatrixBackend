import java.util.Scanner;

/**
 * Hidden driver for "Merge Two Sorted Lists" (LeetCode 21).
 * Reads one line of JSON: [[1,2,4],[1,3,4]]
 * Converts to ListNode chains, calls Solution.mergeTwoLists(l1, l2), prints result as JSON array.
 */
public class Main {
    public static void main(String[] args) {
        try {
            Scanner sc = new Scanner(System.in);
            String line = sc.hasNextLine() ? sc.nextLine().trim() : "[[],[]]";
            sc.close();

            // Parse "[[1,2,4],[1,3,4]]" -> two int arrays (no external JSON lib)
            int[][] arrays = parseTwoArrays(line);
            ListNode l1 = arrayToList(arrays[0]);
            ListNode l2 = arrayToList(arrays[1]);

            Solution solution = new Solution();
            ListNode result = solution.mergeTwoLists(l1, l2);

            System.out.println(listToJson(result));
        } catch (Exception e) {
            System.err.println(e.getClass().getSimpleName() + ": " + e.getMessage());
            e.printStackTrace();
        }
    }

    /** Parse "[[a,b,...],[c,d,...]]" into two int[] (handles empty []). */
    private static int[][] parseTwoArrays(String s) {
        s = s.trim();
        if (!s.startsWith("[") || !s.endsWith("]")) throw new IllegalArgumentException("Expected [[...],[...]]");
        s = s.substring(1, s.length() - 1).trim();
        int sep = findArraySep(s);
        String first = s.substring(0, sep).trim();
        String second = s.substring(sep + 1).trim();
        return new int[][] { parseArray(first), parseArray(second) };
    }

    private static int findArraySep(String s) {
        int depth = 0;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '[') depth++;
            else if (c == ']') depth--;
            else if (c == ',' && depth == 0) return i;
        }
        return -1;
    }

    private static int[] parseArray(String s) {
        s = s.trim();
        if (s.equals("[]") || s.isEmpty()) return new int[0];
        if (!s.startsWith("[") || !s.endsWith("]")) throw new IllegalArgumentException("Expected array: " + s);
        s = s.substring(1, s.length() - 1).trim();
        if (s.isEmpty()) return new int[0];
        String[] parts = s.split(",");
        int[] arr = new int[parts.length];
        for (int i = 0; i < parts.length; i++) arr[i] = Integer.parseInt(parts[i].trim());
        return arr;
    }

    private static ListNode arrayToList(int[] arr) {
        ListNode dummy = new ListNode(0);
        ListNode tail = dummy;
        for (int v : arr) {
            tail.next = new ListNode(v);
            tail = tail.next;
        }
        return dummy.next;
    }

    private static String listToJson(ListNode head) {
        StringBuilder sb = new StringBuilder("[");
        while (head != null) {
            if (sb.length() > 1) sb.append(",");
            sb.append(head.val);
            head = head.next;
        }
        sb.append("]");
        return sb.toString();
    }
}
