/**
 * The agreement letter an employee signs online, before any ERP access starts.
 *
 * Kept in the settings table, apart from the settings that every screen loads:
 *   agreementLetter        the text, once an admin changed it
 *   agreement:<id>         when it was sent and signed
 *   agreement-copy:<id>    exactly what was signed, with the signature. Never changed afterwards.
 */
const { createHash } = require('node:crypto');
const { supabase } = require('../db');
const { issueToken, readToken, sealCode } = require('./signedToken');
const { sendMail, mailConfigured, mailErrorText, mailFrom } = require('./mailer');
const { ERP_URL, isEmail, hasLeft, letterEmail } = require('./staffMail');

const TEXT_KEY = 'agreementLetter';
const STATE = 'agreement:';
const COPY = 'agreement-copy:';
const LINK_DAYS = 30;
const MAX_TEXT = 20000;
const MAX_SIGNATURE = 300000;

const STANDARD_TEXT = `This agreement is between {company} ("the company") and {name}, CNIC {cnic} ("the employee").

1. Position
The employee works for the company as {designation} in the {department} department, starting {join_date}.

2. Duties
The employee carries out the assigned work with care and honesty, follows the instructions of the management, and keeps to the working hours and rules of the company.

3. Confidentiality
Information about customers, orders, prices, designs, vendors and accounts belongs to the company. The employee does not share it with anyone outside the company, during the employment or after it.

4. ERP access
Any login to the company's ERP is personal. The employee does not share the password, opens and changes only what the work requires, and enters correct information. The company can change or stop this access at any time.

5. Designs and property
Designs, files and other work made for the company belong to the company. Equipment, files and money of the company are used only for its work and are returned when the employment ends.

6. Acceptance
The employee has read and understood this agreement and accepts it by signing below.`;

const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };
const plain = (value) => String(value ?? '').trim();
const dayText = (value) => {
  const date = new Date(`${plain(value).slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};

async function readKey(key) {
  const { data, error } = await supabase.from('settings').select('value').eq('key', key).maybeSingle();
  if (error) throw error;
  return data?.value ?? null;
}

async function writeKey(key, value) {
  const { error } = await supabase.from('settings').upsert({ key, value, updated_at: new Date().toISOString() });
  if (error) throw error;
}

async function letterText() {
  const saved = plain((await readKey(TEXT_KEY))?.text);
  return { text: saved || STANDARD_TEXT, standard: !saved, standardText: STANDARD_TEXT };
}

/** An empty text, or the standard one, goes back to the standard text. */
async function saveLetterText(value) {
  const text = plain(value);
  if (text.length > MAX_TEXT) fail('This text is too long.');
  await writeKey(TEXT_KEY, { text: text === STANDARD_TEXT ? '' : text });
  return letterText();
}

function fillLetter(text, employee, company) {
  const values = {
    company: plain(company.name), name: plain(employee.name), cnic: plain(employee.cnic) || '(not given)',
    designation: plain(employee.designation || employee.role) || 'Staff', department: plain(employee.department) === 'Design' ? 'Designing' : plain(employee.department) || 'General',
    join_date: dayText(employee.join_date) || 'on the day of joining', email: plain(employee.email), date: dayText(new Date().toISOString()),
  };
  return text.replace(/\{(\w+)\}/g, (whole, name) => values[name] ?? whole);
}

const textMark = (text) => createHash('sha256').update(text).digest('hex').slice(0, 24);

/** When each employee's letter was sent and signed, by employee id. */
async function agreementStates() {
  const { data, error } = await supabase.from('settings').select('key,value').like('key', `${STATE}%`).limit(1000);
  if (error) throw error;
  return Object.fromEntries((data || []).map(({ key, value }) => [key.slice(STATE.length), value]));
}

const agreementState = async (employeeId) => (await readKey(STATE + employeeId)) || {};
const isSigned = async (employeeId) => !!(await agreementState(employeeId)).signedAt;

/* ---------- sending ---------- */

// Made from the email, so a letter sent to an old address cannot be signed there any more.
const linkState = (employee) => sealCode('staff-agreement', `${employee.id}|${plain(employee.email).toLowerCase()}`, 24);

const linkFor = (employee) => `${ERP_URL}/agreement#${issueToken('staff-agreement', {
  id: String(employee.id), state: linkState(employee), exp: Date.now() + LINK_DAYS * 24 * 60 * 60 * 1000,
})}`;

/** Never throws for a mail problem: the employee is saved, and the letter can be sent again. */
async function sendAgreement(employee, company) {
  if (!mailConfigured()) return { emailSent: false, emailError: 'Email is not set up on the server.' };
  try {
    await sendMail({
      to: plain(employee.email),
      fromName: company.name,
      ...letterEmail({
        name: employee.name,
        companyName: company.name,
        title: 'Please sign your agreement letter',
        message: `Welcome to ${company.name}. Step 1 of 2: read your agreement letter and sign it online. Step 2 is your access to the ERP, which can only start after you have signed.`,
        button: 'Read and sign the letter',
        link: linkFor(employee),
        after: `The link works for ${LINK_DAYS} days. If you did not expect this email, you can ignore it.`,
      }),
    });
  } catch (error) {
    console.error('agreement email', error.code || '', error.message);
    return { emailSent: false, emailError: mailErrorText(error) };
  }
  await writeKey(STATE + employee.id, { ...(await agreementState(employee.id)), sentAt: new Date().toISOString(), email: plain(employee.email) });
  return { emailSent: true };
}

async function findEmployee(employeeId) {
  const { data, error } = await supabase.from('employees').select('*').eq('id', plain(employeeId)).maybeSingle();
  if (error) throw error;
  return data;
}

/** From the button in HR. */
async function sendAgreementTo(employeeId, company) {
  const employee = await findEmployee(employeeId);
  if (!employee) fail('Employee not found', 404);
  if (hasLeft(employee)) fail(`${employee.name} is not an active employee.`, 409);
  if (!isEmail(employee.email)) fail(`HR has no email for ${employee.name}. Add it first.`, 409);
  if (await isSigned(employee.id)) fail(`${employee.name} has already signed.`, 409);
  const result = await sendAgreement(employee, company);
  if (!result.emailSent) fail(`The email did not go: ${result.emailError}`, 502);
  return { ...result, email: plain(employee.email) };
}

/* ---------- the employee's side ---------- */

async function openLetter(token, company) {
  const payload = readToken('staff-agreement', token);
  const employee = payload && await findEmployee(payload.id);
  if (!employee || hasLeft(employee) || payload.state !== linkState(employee)) {
    fail('This link does not work any more. Ask the office to send the letter again.', 410);
  }
  return { employee, text: fillLetter((await letterText()).text, employee, company) };
}

async function readAgreement(token, company) {
  const { employee, text } = await openLetter(token, company);
  const copy = await readKey(COPY + employee.id);
  return copy ? { signed: true, ...copy } : { signed: false, name: employee.name, text, mark: textMark(text) };
}

async function signAgreement(token, body, company) {
  const { employee, text } = await openLetter(token, company);
  if (await readKey(COPY + employee.id)) fail('This letter is already signed.', 409);
  // They sign what they read: a text changed in the meantime has to be read first.
  if (body.mark !== textMark(text)) fail('The letter was changed while you were reading it. Reload the page and read it again.', 409);
  if (body.accepted !== true) fail('Tick that you have read and accept the letter.');
  const signedName = plain(body.signedName).slice(0, 120);
  if (signedName.length < 3) fail('Write your full name.');
  const signature = String(body.signature || '');
  if (!/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(signature) || signature.length > MAX_SIGNATURE) fail('Draw your signature.');
  const signedAt = new Date().toISOString();
  const copy = {
    name: plain(employee.name), signedName, signature, text, signedAt,
    cnic: plain(employee.cnic), employeeCode: plain(employee.employee_code), email: plain(employee.email),
  };
  // An insert, so that a signed letter can never be replaced.
  const { error } = await supabase.from('settings').insert({ key: COPY + employee.id, value: copy, updated_at: signedAt });
  if (error?.code === '23505') fail('This letter is already signed.', 409);
  if (error) throw error;
  await writeKey(STATE + employee.id, { ...(await agreementState(employee.id)), signedAt });
  return { employee, copy };
}

/** Tells the office that access can be given now, when nobody has prepared it yet. */
async function tellOffice(employee, company) {
  try {
    await sendMail({
      to: mailFrom(),
      fromName: company.name,
      ...letterEmail({
        name: 'Admin',
        companyName: company.name,
        title: `${employee.name} has signed the agreement letter`,
        message: `${employee.name} has signed. You can now give access to the ERP in HR, ERP access.`,
        button: 'Open ERP access',
        link: `${ERP_URL}/hr/access`,
      }),
    });
  } catch (error) {
    console.error('agreement notice', error.code || '', error.message);
  }
}

const signedCopy = (employeeId) => readKey(COPY + employeeId);

module.exports = {
  agreementState, agreementStates, isSigned, letterText, readAgreement, saveLetterText, sendAgreement, sendAgreementTo, signAgreement, signedCopy, tellOffice,
};
