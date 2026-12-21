"""Builds the original demo content: question banks and two short practice tests.

    python3 backend/scripts/demo/build_demo_content.py

Writes backend/src/main/resources/demo-content/banks.json and tests.json. The Java backend loads them on the first
start of an empty database (see DemoContentSeeder). Everything here is written for this demo: math questions come
from seeded templates (so every answer is computed, never typed by hand) and the Reading and Writing questions
are short original items. Output is deterministic: the same script always writes the same files.

Question format: docs/QUESTION_BANK_FORMAT.md.
"""

import json
import math
import os
import random
from fractions import Fraction

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "src", "main", "resources", "demo-content")


# ---------- small builders for the question format ----------
def T(s, **kw):
    return {"t": s, **kw}


def M(s):
    return {"m": s}


def para(*runs):
    return {"p": list(runs)}


def disp(*runs):
    return {"d": list(runs)}


def row(*runs):
    return {"runs": list(runs)}


def frac_tex(f):
    f = Fraction(f)
    if f.denominator == 1:
        return str(f.numerator)
    sign = "-" if f < 0 else ""
    return "%s\\frac{%d}{%d}" % (sign, abs(f.numerator), f.denominator)


def signed(n, first=False):
    """+3 / -3 for building expressions like 2x + 3."""
    if first:
        return str(n)
    return ("+ %d" % n) if n >= 0 else ("- %d" % -n)


def quad(a, b, c):
    """a x^2 + b x + c written nicely (terms with a zero coefficient are left out after the first)."""
    out = ("" if a == 1 else "-" if a == -1 else str(a)) + "x^2"
    if b:
        out += (" + " if b > 0 else " - ") + ("" if abs(b) == 1 else str(abs(b))) + "x"
    if c:
        out += (" + %d" % c) if c > 0 else (" - %d" % -c)
    return out


def co(n):
    """A coefficient written the usual way: 1 -> '', -1 -> '-', 3 -> '3'."""
    return "" if n == 1 else "-" if n == -1 else str(n)


def par(n):
    """A number in parentheses when it is negative: 5 -> 5, -5 -> (-5)."""
    return "(%d)" % n if n < 0 else str(n)


def undo(b):
    """Words for removing the constant b from both sides of an equation."""
    return [T("Subtract "), M(str(b))] if b > 0 else [T("Add "), M(str(-b))]


def lin(a, b, var="x"):
    """a x + b written nicely."""
    head = ("" if a == 1 else "-" if a == -1 else str(a)) + var
    if b == 0:
        return head
    return "%s %s" % (head, signed(b))


def mc(rng, correct, wrong):
    """Four options as a dict of rows plus the correct letter. `correct`/`wrong` are lists of runs."""
    wrongs = []
    seen = {json.dumps(correct)}
    for w in wrong:
        k = json.dumps(w)
        if k not in seen:
            seen.add(k)
            wrongs.append(w)
    assert len(wrongs) >= 3, "not enough distinct distractors"
    items = [correct] + wrongs[:3]
    order = [0, 1, 2, 3]
    rng.shuffle(order)
    opts, letter = {}, None
    for pos, idx in enumerate(order):
        opts["ABCD"[pos]] = [row(*items[idx])]
        if idx == 0:
            letter = "ABCD"[pos]
    return opts, letter


def Q(domain, skill, difficulty, stem, rationale, *, options=None, correct=None, section="Math"):
    return {
        "test": section,
        "domain": domain,
        "skill": skill,
        "difficulty": difficulty,
        "correct": str(correct),
        "stem": stem,
        "options": options or {},
        "rationale": rationale,
    }


def svg_right_triangle(a, b, c, unknown=None):
    """Right triangle drawn with legs a (vertical) and b (horizontal); the label of one side can be '?'."""
    W, H = 200, 150
    la, lb, lc = (str(v) for v in (a, b, c))
    if unknown == "a":
        la = "?"
    if unknown == "b":
        lb = "?"
    if unknown == "c":
        lc = "?"
    body = (
        '<polygon points="30,15 30,120 170,120" fill="#eef3ef" stroke="#2d4a40" stroke-width="2"/>'
        '<rect x="30" y="106" width="14" height="14" fill="none" stroke="#2d4a40" stroke-width="1.5"/>'
        '<text x="12" y="72" font-size="15" font-family="Arial" fill="#1f2f29">%s</text>'
        '<text x="92" y="140" font-size="15" font-family="Arial" fill="#1f2f29">%s</text>'
        '<text x="112" y="62" font-size="15" font-family="Arial" fill="#1f2f29">%s</text>'
        '<text x="176" y="136" font-size="15" font-weight="bold" font-family="Arial" fill="#2d4a40">A</text>'
        '<text x="24" y="11" font-size="15" font-weight="bold" font-family="Arial" fill="#2d4a40">B</text>'
        '<text x="12" y="136" font-size="15" font-weight="bold" font-family="Arial" fill="#2d4a40">C</text>' % (la, lb, lc)
    )
    return {"fig": {"svg": body, "w": W, "h": H}}


# ---------- math templates: each takes (rng, level) and returns a question ----------
# level 0 = Easy, 1 = Medium, 2 = Hard. Bigger levels use larger numbers, negatives or an extra step.
def t_linear_one_var(rng, lv):
    a = rng.randint(2, 5 + 3 * lv)
    x = rng.choice([v for v in range(-9 - 3 * lv, 13 + 3 * lv) if v not in (0,)])
    b = rng.randint(-12 - 4 * lv, 15 + 4 * lv)
    c = a * x + b
    stem = [para(T("If "), M("%s = %d" % (lin(a, b), c)), T(", what is the value of "), M("x"), T("?"))]
    opts, letter = mc(rng, [M(str(x))], [[M(str(x + 1))], [M(str(-x))], [M(str(c - b))], [M(str(x - 2))]])
    why = [undo(b) + [T(" on both sides: "), M("%dx = %d" % (a, c - b)), T(". Then divide by "), M(str(a)), T(", so "), M("x = %d" % x), T(".")]]
    return Q("Algebra", "Linear equations in one variable", ["Easy", "Medium", "Hard"][lv], stem, why, options=opts, correct=letter)


def t_fraction_equation(rng, lv):
    k = rng.choice([2, 3, 4, 5, 6])
    x = k * rng.randint(2 + lv, 9 + 3 * lv)
    b = rng.randint(2, 12)
    c = x // k + b
    stem = [para(T("In the equation "), M("\\frac{x}{%d} + %d = %d" % (k, b, c)), T(", what is the value of "), M("x"), T("?"))]
    why = [[T("Subtract "), M(str(b)), T(" to get "), M("\\frac{x}{%d} = %d" % (k, c - b)), T(", then multiply both sides by "), M(str(k)), T(": "), M("x = %d" % x), T(".")]]
    return Q("Algebra", "Linear equations in one variable", ["Easy", "Medium", "Hard"][lv], stem, why, correct=str(x))


def t_system(rng, lv):
    x, y = rng.randint(1, 6 + 2 * lv), rng.randint(1, 6 + 2 * lv)
    a, b = rng.randint(1, 4), rng.randint(1, 4)
    d, e = rng.randint(1, 4), rng.randint(1, 4)
    while a * e - b * d == 0:
        e += 1
    c1, c2 = a * x + b * y, d * x + e * y
    stem = [
        para(T("The system of equations below has the solution "), M("(x, y)"), T(".")),
        disp(M("%sx + %sy = %d" % (co(a), co(b), c1))),
        disp(M("%sx + %sy = %d" % (co(d), co(e), c2))),
        para(T("What is the value of "), M("x + y"), T("?")),
    ]
    why = [[T("Solving the system gives "), M("x = %d" % x), T(" and "), M("y = %d" % y), T(", so "), M("x + y = %d" % (x + y)), T(".")]]
    return Q("Algebra", "Systems of two linear equations in two variables", ["Easy", "Medium", "Hard"][lv], stem, why, correct=str(x + y))


def t_slope(rng, lv):
    x1, y1 = rng.randint(-5, 4), rng.randint(-6, 6)
    dx = rng.randint(1, 4 + lv)
    num = rng.randint(1, 6 + lv) * rng.choice([1, -1])
    x2, y2 = x1 + dx, y1 + num
    f = Fraction(num, dx)
    stem = [para(T("A line in the "), M("xy"), T("-plane passes through the points "), M("(%d, %d)" % (x1, y1)), T(" and "), M("(%d, %d)" % (x2, y2)), T(". What is the slope of the line?"))]
    if f.denominator == 1:
        ans = str(f.numerator)
    else:
        ans = "%d/%d" % (f.numerator, f.denominator)
        dec = float(f)
        text = "%g" % dec
        if abs(dec * 1000 - round(dec * 1000)) < 1e-9 and len(text) <= (6 if dec < 0 else 5):
            ans += ", " + text
    why = [[T("Slope is rise over run: "), M("\\frac{%d - %s}{%d - %s} = %s" % (y2, par(y1), x2, par(x1), frac_tex(f))), T(".")]]
    return Q("Algebra", "Linear functions", ["Easy", "Medium", "Hard"][lv], stem, why, correct=ans)


def t_linear_model(rng, lv):
    fee = rng.choice([20, 25, 30, 40, 45, 50]) + 5 * lv
    rate = rng.randint(8, 20) + 2 * lv
    n = rng.randint(3, 12 + 2 * lv)
    total = fee + rate * n
    stem = [para(T("A gym charges a one-time sign-up fee of $%d plus $%d for each month of membership. After how many months will a member have paid a total of $%d?" % (fee, rate, total)))]
    why = [[T("The total is "), M("%d + %sm" % (fee, co(rate))), T(". Setting it equal to "), M(str(total)), T(" gives "), M("%sm = %d" % (co(rate), total - fee)), T(", so "), M("m = %d" % n), T(".")]]
    return Q("Algebra", "Linear equations in one variable", ["Easy", "Medium", "Hard"][lv], stem, why, correct=str(n))


def t_inequality(rng, lv):
    a = rng.randint(2, 6 + lv)
    b = rng.randint(-10, 10)
    c = rng.randint(10, 40 + 10 * lv)
    bound = Fraction(c - b, a)
    least = math.floor(bound) + 1
    stem = [para(T("What is the least integer value of "), M("x"), T(" that satisfies the inequality "), M("%s > %d" % (lin(a, b), c)), T("?"))]
    opts, letter = mc(rng, [M(str(least))], [[M(str(least - 1))], [M(str(least + 1))], [M(str(least + 2))], [M(str(least - 2))]])
    why = [undo(b) + [T(" and divide by "), M(str(a)), T(": "), M("x > %s" % frac_tex(bound)), T(". The least integer greater than that is "), M(str(least)), T(".")]]
    return Q("Algebra", "Linear inequalities in one or two variables", ["Easy", "Medium", "Hard"][lv], stem, why, options=opts, correct=letter)


def t_intercept(rng, lv):
    m = rng.randint(1, 4 + lv)
    xi = rng.randint(2, 9 + 2 * lv)
    b = -m * xi
    stem = [para(T("The graph of the line "), M("y = %s" % lin(m, b)), T(" crosses the "), M("x"), T("-axis at the point "), M("(h, 0)"), T(". What is the value of "), M("h"), T("?"))]
    why = [[T("On the "), M("x"), T("-axis "), M("y = 0"), T(", so "), M("%s = 0" % lin(m, b)), T(" and "), M("x = %d" % xi), T(".")]]
    return Q("Algebra", "Linear functions", ["Easy", "Medium", "Hard"][lv], stem, why, correct=str(xi))


def t_quadratic_roots(rng, lv):
    p, q = rng.randint(2, 7 + 2 * lv), rng.randint(-8 - 2 * lv, 1)
    if q == 0:
        q = -3
    s, pr = p + q, p * q
    eq = quad(1, -s, pr) + " = 0"
    big = max(p, q)
    stem = [para(T("What is the larger solution to the equation "), M(eq), T("?"))]
    opts, letter = mc(rng, [M(str(big))], [[M(str(min(p, q)))], [M(str(-big))], [M(str(pr))], [M(str(s))]])
    why = [[T("Factor: "), M("(x %s)(x %s) = 0" % (signed(-p), signed(-q))), T(". The solutions are "), M("%d" % p), T(" and "), M("%d" % q), T(", and the larger one is "), M(str(big)), T(".")]]
    return Q("Advanced Math", "Nonlinear equations in one variable", ["Easy", "Medium", "Hard"][lv], stem, why, options=opts, correct=letter)


def t_function_eval(rng, lv):
    a, b, c = rng.randint(1, 3 + lv), rng.randint(-6, 6), rng.randint(-9, 9)
    k = rng.randint(-3 - lv, 4 + lv)
    val = a * k * k + b * k + c
    fx = quad(a, b, c)
    stem = [para(T("The function "), M("f"), T(" is defined by "), M("f(x) = %s" % fx), T(". What is the value of "), M("f(%d)" % k), T("?"))]
    why = [[T("Substitute "), M("x = %d" % k), T(": "), M("%d(%d)^2 + (%d)(%d) + (%d) = %d" % (a, k, b, k, c, val)), T(".")]]
    return Q("Advanced Math", "Nonlinear functions", ["Easy", "Medium", "Hard"][lv], stem, why, correct=str(val))


def t_exponent_equation(rng, lv):
    base = rng.choice([2, 3, 5])
    a = rng.randint(1, 4)
    n = rng.randint(a + 2, a + 8 + 2 * lv)
    x = n - a
    stem = [para(T("If "), M("%d^{x + %d} = %d^{%d}" % (base, a, base, n)), T(", what is the value of "), M("x"), T("?"))]
    opts, letter = mc(rng, [M(str(x))], [[M(str(n))], [M(str(n + a))], [M(str(x + 2))], [M(str(a))]])
    why = [[T("The bases match, so the exponents are equal: "), M("x + %d = %d" % (a, n)), T(", giving "), M("x = %d" % x), T(".")]]
    return Q("Advanced Math", "Equivalent expressions", ["Easy", "Medium", "Hard"][lv], stem, why, options=opts, correct=letter)


def t_exponential_growth(rng, lv):
    p0 = rng.choice([20, 25, 40, 50, 60])
    d = rng.choice([2, 3, 4])
    k = rng.randint(2, 4 + lv)
    t = d * k
    ans = p0 * 2 ** k
    stem = [para(T("A culture of bacteria starts with %d cells and doubles in number every %d hours. How many cells will the culture contain after %d hours?" % (p0, d, t)))]
    why = [[T("In %d hours there are %d doublings, so the count is " % (t, k)), M("%d \\cdot 2^{%d} = %d" % (p0, k, ans)), T(".")]]
    return Q("Advanced Math", "Nonlinear functions", ["Easy", "Medium", "Hard"][lv], stem, why, correct=str(ans))


def t_vertex(rng, lv):
    h, k = rng.randint(-6, 7), rng.randint(-9, 9)
    inner = ("x - %d" % h) if h > 0 else ("x + %d" % -h) if h < 0 else "x"
    expr = "(%s)^2 %s" % (inner, signed(k))
    stem = [para(T("What is the minimum value of the function "), M("f(x) = %s" % expr), T("?"))]
    opts, letter = mc(rng, [M(str(k))], [[M(str(h))], [M(str(-k))], [M(str(h + k))], [M(str(-h))]])
    why = [[T("A squared term is never negative, so the least value of "), M("f"), T(" occurs when it is zero, at "), M("x = %d" % h), T(". The minimum value is "), M(str(k)), T(".")]]
    return Q("Advanced Math", "Nonlinear functions", ["Easy", "Medium", "Hard"][lv], stem, why, options=opts, correct=letter)


def t_expand(rng, lv):
    a, b = rng.randint(1, 6 + lv), rng.randint(-7 - lv, 7 + lv)
    if b == 0:
        b = 3
    stem = [para(T("Which expression is equivalent to "), M("(x %s)(x %s)" % (signed(a), signed(b))), T("?"))]

    def mk(s_, p_):
        return quad(1, s_, p_)

    opts, letter = mc(rng, [M(mk(a + b, a * b))], [[M(mk(a * b, a + b))], [M(mk(a + b, -a * b))], [M(mk(a - b, a * b))], [M(mk(-(a + b), a * b))]])
    why = [[T("Multiply each term: "), M("x \\cdot x + %sx %s %sx %s" % (co(a), "+" if b >= 0 else "-", co(abs(b)), signed(a * b))), T(". Combining like terms gives "), M(mk(a + b, a * b)), T(".")]]
    return Q("Advanced Math", "Equivalent expressions", ["Easy", "Medium", "Hard"][lv], stem, why, options=opts, correct=letter)


def t_percent_of(rng, lv):
    price = rng.choice([40, 60, 80, 120, 150, 200, 240]) + 20 * lv
    pct = rng.choice([10, 15, 20, 25, 30, 40])
    sale = price * (100 - pct) // 100
    stem = [para(T("A jacket regularly costs $%d. During a sale its price is reduced by %d%%. What is the sale price of the jacket, in dollars?" % (price, pct)))]
    why = [[T("The sale price is "), M("%d \\times (1 - 0.%02d) = %d" % (price, pct, sale)), T(" dollars.")]]
    return Q("Problem-Solving and Data Analysis", "Percentages", ["Easy", "Medium", "Hard"][lv], stem, why, correct=str(sale))


def t_percent_change(rng, lv):
    a = rng.choice([20, 40, 50, 80, 100, 200])
    pct = rng.choice([10, 20, 25, 30, 40, 50, 60, 75])
    b = a * (100 + pct) // 100
    stem = [para(T("The number of students in a club increased from %d to %d. By what percent did the membership increase?" % (a, b)))]
    why = [[T("Percent increase is "), M("\\frac{%d - %d}{%d} \\times 100 = %d" % (b, a, a, pct)), T(", so the membership grew by %d%%." % pct)]]
    return Q("Problem-Solving and Data Analysis", "Percentages", ["Easy", "Medium", "Hard"][lv], stem, why, correct=str(pct))


def t_ratio(rng, lv):
    a, b = rng.randint(2, 5), rng.randint(3, 7)
    if a == b:
        b += 1
    k = rng.randint(3, 8 + 2 * lv)
    n = (a + b) * k
    stem = [para(T("In a robotics club the ratio of beginners to experienced members is %d to %d. If the club has %d members in all, how many members are experienced?" % (a, b, n)))]
    why = [[T("The %d parts total "%(a + b)), M("%d + %d = %d" % (a, b, a + b)), T(", so one part is "), M("%d \\div %d = %d" % (n, a + b, k)), T(" members. Experienced members: "), M("%d \\times %d = %d" % (b, k, b * k)), T(".")]]
    return Q("Problem-Solving and Data Analysis", "Ratios, rates, proportional relationships, and units", ["Easy", "Medium", "Hard"][lv], stem, why, correct=str(b * k))


def t_mean(rng, lv):
    m = rng.randint(70, 90)
    while True:
        nums = [rng.randint(m - 18, m + 18) for _ in range(4)]
        fifth = 5 * m - sum(nums)
        if 40 <= fifth <= 100:
            break
    stem = [para(T("Four of the five scores on a quiz are %s. If the mean of all five scores is %d, what is the fifth score?" % (", ".join(map(str, nums)), m)))]
    why = [[T("The five scores must total "), M("5 \\times %d = %d" % (m, 5 * m)), T(". The four known scores total %d, so the fifth is " % sum(nums)), M(str(fifth)), T(".")]]
    return Q("Problem-Solving and Data Analysis", "One-variable data: distributions and measures of center and spread", ["Easy", "Medium", "Hard"][lv], stem, why, correct=str(fifth))


def t_median(rng, lv):
    data = sorted(rng.sample(range(3, 40 + 10 * lv), 7))
    med = data[3]
    shuffled = data[:]
    rng.shuffle(shuffled)
    stem = [para(T("Seven delivery times, in minutes, are listed: %s. What is the median delivery time?" % ", ".join(map(str, shuffled))))]
    opts, letter = mc(rng, [M(str(med))], [[M(str(data[2]))], [M(str(data[4]))], [M(str(round(sum(data) / 7)))], [M(str(data[-1] - data[0]))]])
    why = [[T("Order the values: %s. The middle (fourth) value is " % ", ".join(map(str, data))), M(str(med)), T(".")]]
    return Q("Problem-Solving and Data Analysis", "One-variable data: distributions and measures of center and spread", ["Easy", "Medium", "Hard"][lv], stem, why, options=opts, correct=letter)


def t_unit_rate(rng, lv):
    miles = rng.choice([90, 120, 150, 180, 210]) + 30 * lv
    hrs = rng.choice([2, 3, 5, 6])
    while miles % hrs:
        miles += 10
    more = rng.randint(2, 8)
    ans = miles // hrs * more
    stem = [para(T("A train travels %d miles in %d hours at a constant speed. At this rate, how many miles will it travel in %d hours?" % (miles, hrs, more)))]
    why = [[T("The speed is "), M("%d \\div %d = %d" % (miles, hrs, miles // hrs)), T(" miles per hour, so in %d hours it travels " % more), M("%d \\times %d = %d" % (miles // hrs, more, ans)), T(" miles.")]]
    return Q("Problem-Solving and Data Analysis", "Ratios, rates, proportional relationships, and units", ["Easy", "Medium", "Hard"][lv], stem, why, correct=str(ans))


def t_probability(rng, lv):
    red, blue = rng.randint(2, 9), rng.randint(2, 9 + 2 * lv)
    green = rng.randint(1, 6)
    n = red + blue + green
    f = Fraction(blue, n)
    stem = [para(T("A bag contains %d red marbles, %d blue marbles, and %d green marbles. One marble is chosen at random. What is the probability that it is blue?" % (red, blue, green)))]
    wrongs = [[M(frac_tex(Fraction(blue, n - 1) if blue != n - 1 else Fraction(blue + 1, n)))], [M(frac_tex(Fraction(red, n)))], [M(frac_tex(Fraction(blue, red + blue)))], [M(frac_tex(Fraction(green, n)))], [M(frac_tex(Fraction(blue + 1, n)))]]
    opts, letter = mc(rng, [M(frac_tex(f))], wrongs)
    why = [[T("There are %d marbles in all and %d of them are blue, so the probability is " % (n, blue)), M("\\frac{%d}{%d}" % (blue, n))]]
    if f.denominator != n:
        why[0] += [T(", which simplifies to "), M(frac_tex(f))]
    why[0].append(T("."))
    return Q("Problem-Solving and Data Analysis", "Probability and conditional probability", ["Easy", "Medium", "Hard"][lv], stem, why, options=opts, correct=letter)


def t_circle_area(rng, lv):
    d = rng.choice([6, 8, 10, 12, 14, 16, 20]) + 2 * lv
    r = d // 2
    stem = [para(T("A circular garden has a diameter of %d meters. What is the area of the garden, in square meters?" % d))]
    opts, letter = mc(rng, [M("%d\\pi" % (r * r))], [[M("%d\\pi" % (2 * r))], [M("%d\\pi" % (d * d))], [M("%d\\pi" % (r * r * 2))], [M("%d\\pi" % (d * 2))]])
    why = [[T("The radius is "), M(str(r)), T(" meters, so the area is "), M("\\pi r^2 = %d\\pi" % (r * r)), T(" square meters.")]]
    return Q("Geometry and Trigonometry", "Area and volume", ["Easy", "Medium", "Hard"][lv], stem, why, options=opts, correct=letter)


def t_pythagorean(rng, lv):
    a, b, c = rng.choice([(3, 4, 5), (5, 12, 13), (8, 15, 17), (7, 24, 25), (6, 8, 10), (9, 12, 15), (12, 16, 20), (20, 21, 29)][: 4 + 2 * lv])
    stem = [
        para(T("In right triangle ABC shown, the legs have lengths %d and %d. What is the length of the hypotenuse?" % (a, b))),
        svg_right_triangle(a, b, c, unknown="c"),
    ]
    why = [[T("By the Pythagorean theorem the hypotenuse is "), M("\\sqrt{%d^2 + %d^2} = \\sqrt{%d} = %d" % (a, b, a * a + b * b, c)), T(".")]]
    return Q("Geometry and Trigonometry", "Right triangles and trigonometry", ["Easy", "Medium", "Hard"][lv], stem, why, correct=str(c))


def t_angle_sum(rng, lv):
    a = rng.randint(30, 70)
    b = rng.randint(35, 80 + 5 * lv)
    c = 180 - a - b
    stem = [para(T("In triangle "), M("ABC"), T(", the measure of angle "), M("A"), T(" is %d° and the measure of angle " % a), M("B"), T(" is %d°. What is the measure, in degrees, of angle " % b), M("C"), T("?"))]
    why = [[T("The angles of a triangle add to 180°, so angle "), M("C"), T(" is "), M("180 - %d - %d = %d" % (a, b, c)), T(" degrees.")]]
    return Q("Geometry and Trigonometry", "Lines, angles, and triangles", ["Easy", "Medium", "Hard"][lv], stem, why, correct=str(c))


def t_similar(rng, lv):
    k = rng.randint(2, 4 + lv)
    s1, s2 = rng.randint(3, 8), rng.randint(4, 9)
    stem = [para(T("Triangle "), M("DEF"), T(" is similar to triangle "), M("ABC"), T(". Side "), M("AB"), T(" has length %d and side " % s1), M("DE"), T(" has length %d. If side " % (s1 * k)), M("BC"), T(" has length %d, what is the length of side " % s2), M("EF"), T("?"))]
    why = [[T("The scale factor is "), M("%d \\div %d = %d" % (s1 * k, s1, k)), T(", so "), M("EF = %d \\times %d = %d" % (k, s2, k * s2)), T(".")]]
    return Q("Geometry and Trigonometry", "Lines, angles, and triangles", ["Easy", "Medium", "Hard"][lv], stem, why, correct=str(k * s2))


def t_sine(rng, lv):
    a, b, c = rng.choice([(3, 4, 5), (5, 12, 13), (8, 15, 17), (7, 24, 25)][: 2 + lv])
    stem = [
        para(T("In the right triangle shown, the side opposite angle "), M("A"), T(" has length %d and the hypotenuse has length %d. What is the value of " % (a, c)), M("\\sin A"), T("?")),
        svg_right_triangle(a, b, c, unknown="b"),
    ]
    f = Fraction(a, c)
    opts, letter = mc(rng, [M(frac_tex(f))], [[M(frac_tex(Fraction(b, c)))], [M(frac_tex(Fraction(a, b)))], [M(frac_tex(Fraction(c, a)))], [M(frac_tex(Fraction(b, a)))]])
    why = [[M("\\sin A"), T(" is the opposite side over the hypotenuse: "), M("\\frac{%d}{%d}" % (a, c)), T(".")]]
    return Q("Geometry and Trigonometry", "Right triangles and trigonometry", ["Easy", "Medium", "Hard"][lv], stem, why, options=opts, correct=letter)


def t_rectangle(rng, lv):
    w = rng.randint(3, 9 + 2 * lv)
    extra = rng.randint(2, 7)
    L = w + extra
    P = 2 * (L + w)
    stem = [para(T("A rectangle has a perimeter of %d centimeters. Its length is %d centimeters more than its width. What is the area of the rectangle, in square centimeters?" % (P, extra)))]
    why = [[T("Half the perimeter is "), M("%d = w + (w + %d)" % (P // 2, extra)), T(", so "), M("w = %d" % w), T(" and the length is "), M(str(L)), T(". The area is "), M("%d \\times %d = %d" % (w, L, w * L)), T(".")]]
    return Q("Geometry and Trigonometry", "Area and volume", ["Easy", "Medium", "Hard"][lv], stem, why, correct=str(w * L))


TEMPLATES = [
    t_linear_one_var, t_fraction_equation, t_system, t_slope, t_linear_model, t_inequality, t_intercept,
    t_quadratic_roots, t_function_eval, t_exponent_equation, t_exponential_growth, t_vertex, t_expand,
    t_percent_of, t_percent_change, t_ratio, t_mean, t_median, t_unit_rate, t_probability,
    t_circle_area, t_pythagorean, t_angle_sum, t_similar, t_sine, t_rectangle,
]


def make_math(prefix, templates, level, count_each, seed):
    out = []
    for ti, tpl in enumerate(templates):
        for i in range(count_each):
            rng = random.Random("%s-%s-%d-%d" % (seed, tpl.__name__, level, i))
            q = tpl(rng, level)
            q["externalId"] = "%s-%02d-%d" % (prefix, ti + 1, i + 1)
            out.append(q)
    return out


# ---------- Reading and Writing: short original items ----------
RW = [
    # id, domain, skill, difficulty, stem paragraphs, options, correct, rationale
    ("wic1", "Craft and Structure", "Words, Phrases, and Context", "Easy",
     ["The committee's decision was ______, leaving no room for further debate.", "Which choice completes the text with the most logical and precise word or phrase?"],
     ["tentative", "definitive", "ambiguous", "reluctant"], "B",
     "A decision that leaves no room for debate is final, so \"definitive\" fits. The other words suggest doubt."),
    ("wic2", "Craft and Structure", "Words, Phrases, and Context", "Medium",
     ["Although the novelist's early work was largely ______ by critics, her later books earned praise from readers and reviewers alike.", "Which choice completes the text with the most logical and precise word or phrase?"],
     ["celebrated", "overlooked", "imitated", "revised"], "B",
     "\"Although\" signals a contrast with the praise she later received, so her early work was ignored or \"overlooked\"."),
    ("wic3", "Craft and Structure", "Words, Phrases, and Context", "Hard",
     ["The physicist's explanation was so ______ that even readers with no background in the subject could follow it.", "Which choice completes the text with the most logical and precise word or phrase?"],
     ["lucid", "elaborate", "speculative", "cursory"], "A",
     "An explanation that non-experts can follow is clear, which is what \"lucid\" means."),
    ("wic4", "Craft and Structure", "Words, Phrases, and Context", "Easy",
     ["Because the trail was steep and covered in loose rock, the hikers moved ______.", "Which choice completes the text with the most logical and precise word or phrase?"],
     ["cautiously", "carelessly", "eagerly", "noisily"], "A",
     "Steep, loose ground calls for careful movement, so \"cautiously\" is the logical choice."),
    ("wic5", "Craft and Structure", "Words, Phrases, and Context", "Medium",
     ["When asked about the report, the mayor gave a deliberately ______ answer, neither confirming nor denying its findings.", "Which choice completes the text with the most logical and precise word or phrase?"],
     ["forthright", "noncommittal", "hostile", "enthusiastic"], "B",
     "Neither confirming nor denying describes a \"noncommittal\" answer."),
    ("wic6", "Craft and Structure", "Words, Phrases, and Context", "Hard",
     ["Critics praised the architect's ______ approach, which refused to follow any single tradition and instead blended several.", "Which choice completes the text with the most logical and precise word or phrase?"],
     ["eclectic", "rigid", "derivative", "nostalgic"], "A",
     "Drawing on several traditions is an \"eclectic\" approach."),
    ("ci1", "Information and Ideas", "Central Ideas and Details", "Medium",
     ["Urban gardens, once seen as a hobby, now supply a meaningful share of fresh produce to some city neighborhoods. In a study of three cities, households near community gardens ate more vegetables each week than households farther away. Researchers caution, however, that gardens alone cannot close gaps in food access.",
      "Which choice best states the main idea of the text?"],
     ["Community gardens are mainly a leisure activity.", "Community gardens can raise vegetable intake nearby, but they do not by themselves solve food-access problems.", "Cities should replace grocery stores with community gardens.", "Researchers disagree about whether gardens help at all."], "B",
     "The text reports a benefit of gardens and then a limit on what they can achieve, which is what choice B combines."),
    ("ci2", "Information and Ideas", "Central Ideas and Details", "Easy",
     ["An octopus has no bones. The only hard part of its body is its beak, so it can squeeze through any opening at least as large as that beak.", "Which choice best states the main idea of the text?"],
     ["An octopus's soft body lets it pass through very small gaps.", "An octopus's beak is made of bone.", "Octopuses avoid narrow spaces.", "Octopuses are larger than most sea animals."], "A",
     "The text links the octopus's lack of bones to its ability to fit through small openings."),
    ("inf1", "Information and Ideas", "Inferences", "Medium",
     ["Biologists found that a certain lichen grows only where the air is clean. At every survey site within 200 meters of a highway, the lichen was absent.", "Which choice most logically completes the text? The absence of the lichen near the highway suggests that ______"],
     ["the air near the highway is likely more polluted than the air elsewhere.", "highways cause lichens to grow faster.", "the lichen prefers noisy locations.", "no lichens can grow near roads of any kind."], "A",
     "If the lichen needs clean air and is missing near the highway, the air there is probably less clean."),
    ("inf2", "Information and Ideas", "Inferences", "Hard",
     ["Dendrochronologists date wood by matching its ring pattern to a reference sequence. A barn beam with bark still attached showed 40 rings that matched the years 1802 through 1841 in the sequence.", "Which choice is best supported by the text?"],
     ["The tree was probably cut down soon after 1841.", "The barn was built before 1802.", "The tree was planted in 1841.", "The reference sequence is unreliable."], "A",
     "Bark still on the beam means the outermost ring is the tree's last year of growth, 1841, so it was cut shortly afterward."),
    ("conv1", "Standard English Conventions", "Boundaries", "Easy",
     ["Marta packed three items for the trip ______ a map, a compass, and a flashlight.", "Which choice completes the text so that it conforms to the conventions of Standard English?"],
     ["trip:", "trip;", "trip,", "trip"], "A",
     "A colon correctly introduces a list that follows a complete sentence."),
    ("conv2", "Standard English Conventions", "Form, Structure, and Sense", "Easy",
     ["Each of the volunteers ______ assigned a table at the fundraiser.", "Which choice completes the text so that it conforms to the conventions of Standard English?"],
     ["were", "was", "have been", "are"], "B",
     "\"Each\" is singular, so the verb must be singular: \"was\"."),
    ("conv3", "Standard English Conventions", "Form, Structure, and Sense", "Medium",
     ["The collection of rare coins ______ displayed in the museum's lobby.", "Which choice completes the text so that it conforms to the conventions of Standard English?"],
     ["are", "were", "is", "have been"], "C",
     "The subject is \"collection\" (singular), not \"coins\", so the verb is \"is\"."),
    ("conv4", "Standard English Conventions", "Form, Structure, and Sense", "Medium",
     ["By the time the rescue team arrived, the storm ______ for three hours.", "Which choice completes the text so that it conforms to the conventions of Standard English?"],
     ["raged", "has raged", "had been raging", "rages"], "C",
     "An action that began before and continued up to a past moment takes the past perfect progressive: \"had been raging\"."),
    ("conv5", "Standard English Conventions", "Boundaries", "Medium",
     ["The lighthouse, built in 1857 ______ is still used to guide ships through the narrow channel.", "Which choice completes the text so that it conforms to the conventions of Standard English?"],
     ["1857,", "1857", "1857;", "1857:"], "A",
     "The phrase \"built in 1857\" is nonessential, so it is closed with a comma to match the comma that opens it."),
    ("conv6", "Standard English Conventions", "Form, Structure, and Sense", "Medium",
     ["The ______ decision to adjourn the meeting surprised several committee members.", "Which choice completes the text so that it conforms to the conventions of Standard English?"],
     ["chairs'", "chair's", "chairs", "chair"], "B",
     "One chair owns the decision, so the singular possessive \"chair's\" is correct."),
    ("tr1", "Expression of Ideas", "Transitions", "Medium",
     ["The first prototype overheated within minutes. ______ the engineers redesigned the cooling system.", "Which choice completes the text with the most logical transition?"],
     ["Similarly,", "Consequently,", "Meanwhile,", "Likewise,"], "B",
     "The redesign happened because of the overheating, which calls for \"Consequently\"."),
    ("tr2", "Expression of Ideas", "Transitions", "Hard",
     ["Solar panels are efficient in sunny regions. ______ recent tests show that they perform adequately even in cloudy climates.", "Which choice completes the text with the most logical transition?"],
     ["Instead,", "Moreover,", "Consequently,", "Previously,"], "B",
     "The second sentence adds another point in the same direction, so \"Moreover\" fits."),
    ("tr3", "Expression of Ideas", "Transitions", "Easy",
     ["I wanted to walk to the library. ______ it started to rain, so I took the bus.", "Which choice completes the text with the most logical transition?"],
     ["For example,", "However,", "Similarly,", "Therefore,"], "B",
     "The rain contrasts with the plan to walk, so \"However\" is correct."),
    ("syn1", "Expression of Ideas", "Rhetorical Synthesis", "Medium",
     ["While researching a topic, a student took these notes:", "• The Alder Street Bridge opened in 1932.\n• It cost 6.4 million dollars to build.\n• It connects the towns of Marlow and Ashby.", "The student wants to emphasize how expensive the bridge was. Which choice most effectively does this?"],
     ["The Alder Street Bridge, which opened in 1932, connects Marlow and Ashby.", "Opened in 1932, the bridge linking Marlow and Ashby cost 6.4 million dollars to build.", "Marlow and Ashby are connected by a bridge on Alder Street.", "The Alder Street Bridge is an old bridge between two towns."], "B",
     "Only choice B states the cost, which is the point the student wants to stress."),
]


def rw_question(item):
    ext, domain, skill, diff, paras, opts, correct, why = item
    stem = []
    for p in paras:
        if p.startswith("•"):
            stem.append(para(T(p.replace("\n", "  "))))
        else:
            stem.append(para(T(p)))
    options = {"ABCD"[i]: [row(T(o))] for i, o in enumerate(opts)}
    return Q(domain, skill, diff, stem, [[T(why)]], options=options, correct=correct, section="Reading and Writing") | {"externalId": "demo-rw-" + ext}


def rw(ids):
    by = {i[0]: i for i in RW}
    return [rw_question(by[i]) for i in ids]


def build():
    core = make_math("core", TEMPLATES, 0, 1, "core") + make_math("core-m", TEMPLATES, 1, 1, "coreM")
    for q in core:
        q["externalId"] = "demo-" + q["externalId"]
    hard = make_math("hard", [t for t in TEMPLATES if t not in (t_angle_sum, t_circle_area, t_percent_of)], 2, 1, "hard")
    for q in hard:
        q["externalId"] = "demo-" + q["externalId"]
    rw_bank = rw(["wic1", "wic3", "ci1", "conv1", "conv3", "tr1", "ci2", "wic5"])

    # Practice test questions are separate items that never appear in the visible banks.
    def tmath(prefix, picks, level, seed):
        out = []
        for i, tpl in enumerate(picks):
            rng = random.Random("%s-%s-%d" % (seed, tpl.__name__, i))
            q = tpl(rng, level)
            q["externalId"] = "demo-%s-%02d" % (prefix, i + 1)
            out.append(q)
        return out

    pool = [t_linear_one_var, t_system, t_slope, t_quadratic_roots, t_function_eval, t_percent_change,
            t_ratio, t_mean, t_pythagorean, t_similar, t_exponential_growth, t_inequality]
    pool2 = [t_fraction_equation, t_linear_model, t_vertex, t_expand, t_percent_of, t_probability,
             t_median, t_unit_rate, t_sine, t_rectangle, t_exponent_equation, t_intercept]
    t1m1, t1m2 = tmath("t1m1", pool[:6], 1, "t1"), tmath("t1m2", pool[6:], 2, "t1")
    t2m1, t2m2 = tmath("t2m1", pool2[:6], 1, "t2"), tmath("t2m2", pool2[6:], 2, "t2")
    t1r1, t1r2 = rw(["wic2", "inf1", "conv2"]), rw(["conv4", "tr2", "syn1"])
    t2r1, t2r2 = rw(["conv5", "conv6", "inf2"]), rw(["tr3", "wic4", "wic6"])
    for g, tag in ((t1r1, "t1r1"), (t1r2, "t1r2"), (t2r1, "t2r1"), (t2r2, "t2r2")):
        for q in g:
            q["externalId"] += "-" + tag

    banks = [
        {"name": "Core Practice Bank", "description": "Original SAT-style math questions across the four content domains, written for this demo.", "hidden": False, "questions": core},
        {"name": "Hard Math Drills", "description": "Harder original math problems with larger numbers and extra steps.", "hidden": False, "questions": hard},
        {"name": "Reading and Writing Starters", "description": "Short original Reading and Writing questions: vocabulary in context, grammar, transitions and inference.", "hidden": False, "questions": rw_bank},
        {"name": "Demo practice test questions", "description": "Holds the questions of the demo practice tests. Not shown in the Question Bank.", "hidden": True,
         "questions": t1r1 + t1r2 + t1m1 + t1m2 + t2r1 + t2r2 + t2m1 + t2m2},
    ]

    def mod(section, name, qs, seconds, brk):
        return {"section": section, "name": name, "durationSeconds": seconds, "breakAfterSeconds": brk, "externalIds": [q["externalId"] for q in qs]}

    tests = [
        {"name": "Demo Practice Test 1", "description": "A short sample test with the real structure: two Reading and Writing modules and two Math modules of original questions.",
         "modules": [mod("READING_WRITING", "Reading and Writing, Module 1", t1r1, 600, 0), mod("READING_WRITING", "Reading and Writing, Module 2", t1r2, 600, 300),
                     mod("MATH", "Math, Module 1", t1m1, 900, 0), mod("MATH", "Math, Module 2", t1m2, 900, 0)]},
        {"name": "Demo Practice Test 2", "package": 2, "description": "A second short sample test. Questions are original and the answers are computed by the generator script.",
         "modules": [mod("READING_WRITING", "Reading and Writing, Module 1", t2r1, 600, 0), mod("READING_WRITING", "Reading and Writing, Module 2", t2r2, 600, 300),
                     mod("MATH", "Math, Module 1", t2m1, 900, 0), mod("MATH", "Math, Module 2", t2m2, 900, 0)]},
    ]
    return banks, tests


def validate(banks):
    seen = set()
    for b in banks:
        for q in b["questions"]:
            assert q["externalId"] not in seen, "duplicate " + q["externalId"]
            seen.add(q["externalId"])
            assert len(q["externalId"]) <= 60
            if q["options"]:
                assert q["correct"] in "ABCD" and len(q["correct"]) == 1, q["externalId"]
            else:
                for part in q["correct"].split(","):
                    s = part.strip()
                    assert 0 < len(s) <= (6 if s.startswith("-") else 5), (q["externalId"], s)


if __name__ == "__main__":
    banks, tests = build()
    validate(banks)
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, "banks.json"), "w", encoding="utf-8") as f:
        json.dump(banks, f, ensure_ascii=False, indent=1)
    with open(os.path.join(OUT, "tests.json"), "w", encoding="utf-8") as f:
        json.dump(tests, f, ensure_ascii=False, indent=1)
    print({b["name"]: len(b["questions"]) for b in banks}, "tests:", [t["name"] for t in tests])
