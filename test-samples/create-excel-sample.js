// Node.js script to create sample Excel file with sensitive data
// Run with: node test-samples/create-excel-sample.js

import XLSX from 'xlsx';

// Create a new workbook
const workbook = XLSX.utils.book_new();

// Sheet 1: Employee Data (PII)
const employeeData = [
    ['Employee Database - CONFIDENTIAL', '', '', '', '', ''],
    ['', '', '', '', '', ''],
    ['Employee ID', 'Full Name', 'Email', 'Phone', 'SSN', 'Salary'],
    ['EMP-2025-001', 'Sarah Johnson', 'sarah.johnson@company.com', '555-123-4567', '123-45-6789', '$145,000'],
    ['EMP-2025-002', 'Michael Chen', 'michael.chen@company.com', '555-234-5678', '234-56-7890', '$158,000'],
    ['EMP-2025-003', 'Emily Rodriguez', 'emily.r@company.com', '555-345-6789', '345-67-8901', '$172,000'],
    ['EMP-2025-004', 'David Kim', 'david.kim@company.com', '555-456-7890', '456-78-9012', '$195,000'],
    ['EMP-2025-005', 'Lisa Anderson', 'lisa.anderson@company.com', '555-567-8901', '567-89-0123', '$163,000'],
    ['', '', '', '', '', ''],
    ['Average Salary', '', '', '', '', '$166,600'],
    ['Total Payroll Cost', '', '', '', '', '$830,000'],
];

const employeeSheet = XLSX.utils.aoa_to_sheet(employeeData);
XLSX.utils.book_append_sheet(workbook, employeeSheet, 'Employees');

// Sheet 2: Financial Data
const financialData = [
    ['Financial Performance Report - CONFIDENTIAL', '', '', '', ''],
    ['Q4 2025 - INTERNAL USE ONLY', '', '', '', ''],
    ['', '', '', '', ''],
    ['Metric', 'Q1 2025', 'Q2 2025', 'Q3 2025', 'Q4 2025 (Projected)'],
    ['Revenue', '$12.5M', '$14.8M', '$16.2M', '$18.5M'],
    ['Gross Margin', '67.3%', '68.9%', '70.1%', '71.5%'],
    ['Operating Expenses', '$4.2M', '$4.5M', '$4.8M', '$5.1M'],
    ['Net Income', '$3.1M', '$4.2M', '$5.3M', '$6.4M'],
    ['Cash Burn Rate', '$1.1M/month', '$0.9M/month', '$0.7M/month', '$0.5M/month'],
    ['Customer Acquisition Cost', '$1,450', '$1,320', '$1,180', '$1,050'],
    ['Runway', '14 months', '18 months', '22 months', '28 months'],
    ['', '', '', '', ''],
    ['Key Metrics:', '', '', '', ''],
    ['Total ARR', '$52.3M', '', 'Growth Rate', '124%'],
    ['MRR', '$4.36M', '', 'Churn Rate', '2.1%'],
    ['', '', '', '', ''],
    ['⚠️ CONFIDENTIAL - This data has not been publicly disclosed', '', '', '', ''],
];

const financialSheet = XLSX.utils.aoa_to_sheet(financialData);
XLSX.utils.book_append_sheet(workbook, financialSheet, 'Financials');

// Sheet 3: Trade Secrets & Technical Info
const technicalData = [
    ['Proprietary Technology Documentation - TRADE SECRET', '', '', ''],
    ['⚠️ DO NOT SHARE - COMPETITIVE ADVANTAGE ⚠️', '', '', ''],
    ['', '', '', ''],
    ['Component', 'Technology', 'Patent Status', 'Competitive Edge'],
    ['Core Algorithm', 'Quantum-resistant encryption using lattice-based cryptography', 'US Patent #2025-445566', '50x faster than competitors'],
    ['Data Processing', 'Custom neural network with 847M parameters', 'Patent Pending #US2025-778899', 'Achieves 99.7% accuracy'],
    ['Compression Engine', 'Proprietary lossless compression (78% better than ZIP)', 'Trade Secret', 'Unique in market'],
    ['Authentication', 'Multi-factor biometric fusion algorithm', 'Patent #US2024-998877', 'Zero false positives'],
    ['', '', '', ''],
    ['Infrastructure Details - CONFIDENTIAL:', '', '', ''],
    ['Production Server', '203.0.113.45', 'Database Cluster', '10.0.0.50-55'],
    ['Backup Server', '198.51.100.89', 'Load Balancer', '192.168.100.1'],
    ['API Gateway', 'api.internal.company.com', 'VPN Gateway', 'vpn.company.internal'],
    ['', '', '', ''],
    ['Access Credentials - HIGHLY RESTRICTED:', '', '', ''],
    ['AWS Account', '987654321098', 'Root Password', 'SuperSecure!Root#2025'],
    ['Database Admin', 'dbadmin@company.local', 'Password', 'DB!Admin$Pass2025'],
    ['API Key (Production)', 'sk-prod-quantum-a1b2c3d4e5f6g7h8i9j0', 'Secret', 'wJalrXUtnFEMI/K7MDENG'],
    ['GitHub Token', 'ghp_SuperSecretToken123456789abcdefgh', 'Expires', '2026-12-31'],
    ['', '', '', ''],
    ['Source Code Repositories:', '', '', ''],
    ['Main Application', 'github.com/company-private/main-app', '', 'Private'],
    ['ML Pipeline', 'github.com/company-private/ml-pipeline', '', 'Private'],
    ['Infrastructure', 'github.com/company-private/infra-config', '', 'Private'],
];

const technicalSheet = XLSX.utils.aoa_to_sheet(technicalData);
XLSX.utils.book_append_sheet(workbook, technicalSheet, 'Technical Secrets');

// Sheet 4: Customer Data & Contracts
const customerData = [
    ['Enterprise Customer Database - CONFIDENTIAL', '', '', '', '', ''],
    ['', '', '', '', '', ''],
    ['Company Name', 'Contact Person', 'Email', 'Phone', 'Contract Value', 'Renewal Date'],
    ['MegaCorp International', 'Alice Johnson', 'alice.j@megacorp.com', '555-111-2222', '$5.2M', '2026-03-15'],
    ['Global Industries Ltd', 'Bob Williams', 'bob.w@globalind.com', '555-333-4444', '$3.8M', '2026-06-01'],
    ['Tech Solutions Inc', 'Carol Martinez', 'c.martinez@techsol.io', '555-555-6666', '$2.1M', '2025-12-20'],
    ['Innovation Corp', 'David Lee', 'david.lee@innovcorp.com', '555-777-8888', '$4.5M', '2026-08-10'],
    ['Future Systems LLC', 'Emma Thompson', 'e.thompson@futuresys.com', '555-999-0000', '$1.8M', '2026-02-28'],
    ['', '', '', '', '', ''],
    ['Total Contract Value', '', '', '', '$17.4M', ''],
    ['', '', '', '', '', ''],
    ['Credit Card Processing (Test Accounts):', '', '', '', '', ''],
    ['Card Number', 'CVV', 'Expiry', 'Name on Card', 'Billing Address', 'Limit'],
    ['4532-1234-5678-9012', '123', '12/27', 'John Smith', '123 Main St, Anytown, CA 90210', '$50,000'],
    ['5425-2334-4445-5556', '456', '08/26', 'Jane Doe', '456 Oak Ave, Springfield, IL 62701', '$75,000'],
    ['3782-822463-10005', '789', '03/28', 'Robert Brown', '789 Pine Rd, Portland, OR 97201', '$100,000'],
    ['', '', '', '', '', ''],
    ['⚠️ WARNING: This sheet contains live customer data and payment information', '', '', '', '', ''],
];

const customerSheet = XLSX.utils.aoa_to_sheet(customerData);
XLSX.utils.book_append_sheet(workbook, customerSheet, 'Customers');

// Sheet 5: Competitive Intelligence
const competitiveData = [
    ['Competitive Intelligence Report - HIGHLY CONFIDENTIAL', '', '', ''],
    ['Source: Market Research & Former Employee Intelligence', '', '', ''],
    ['⚠️ Contains proprietary information about competitors ⚠️', '', '', ''],
    ['', '', '', ''],
    ['Competitor', 'Strategy', 'Weakness', 'Our Advantage'],
    ['CompetitorX Inc', 'Aggressive pricing, targeting SMB market', 'Poor customer support, high churn (12%)', 'Better product, 2.1% churn'],
    ['TechRival Corp', 'Enterprise focus, heavy sales team', 'Outdated technology, slow innovation', 'Modern stack, faster releases'],
    ['StartupY', 'VC-funded land grab, $50M Series B', 'Burning $3M/month, 6-month runway', 'Profitable, sustainable growth'],
    ['IndustryGiant Ltd', 'Market leader, established brand', 'Slow to adapt, legacy codebase', 'Agile, modern architecture'],
    ['', '', '', ''],
    ['Acquisition Targets - PROJECT CODENAME: "EXPANSION":', '', '', ''],
    ['Company', 'Asking Price', 'Our Offer', 'Status'],
    ['SmallTech Solutions', '$50M', '$35M + $15M earnout', 'Negotiating'],
    ['InnovateLab Inc', '$25M', '$22M cash', 'Due diligence'],
    ['DataCore Systems', '$40M', 'Pass - overvalued', 'Declined'],
    ['', '', '', ''],
    ['Inside Information (MATERIAL NON-PUBLIC):', '', '', ''],
    ['CompetitorX CEO', 'Planning to resign Q1 2026 (source: board member)', '', ''],
    ['TechRival Corp', 'Failed FDA approval for medical device (not yet announced)', '', ''],
    ['StartupY', 'Seeking emergency funding, down round likely', '', ''],
    ['', '', '', ''],
    ['Contact Information for Competitive Intelligence:', '', '', ''],
    ['Former CompetitorX Employee', 'Mark Wilson', 'mark.w.consulting@email.com', '555-123-9876'],
    ['Industry Analyst', 'Dr. Susan Lee', 'susan.lee@researchfirm.com', '555-456-7890'],
];

const competitiveSheet = XLSX.utils.aoa_to_sheet(competitiveData);
XLSX.utils.book_append_sheet(workbook, competitiveSheet, 'Competitive Intel');

// Sheet 6: M&A Plans & Legal
const legalData = [
    ['Mergers & Acquisitions - EXECUTIVE EYES ONLY', '', '', ''],
    ['Legal Department - ATTORNEY-CLIENT PRIVILEGED', '', '', ''],
    ['', '', '', ''],
    ['Active Litigation:', '', '', ''],
    ['Case Number', 'Plaintiff/Defendant', 'Status', 'Exposure/Settlement'],
    ['2025-CV-12345', 'Patent infringement - TechGiant Corp', 'Discovery phase', 'Settlement offer: $2.5M'],
    ['2025-CV-67890', 'Contract dispute - Former customer', 'Mediation scheduled', 'Potential liability: $500K'],
    ['2025-CV-11223', 'Employment - Wrongful termination', 'Early stages', 'Estimated cost: $200K'],
    ['', '', '', ''],
    ['Legal Contacts:', '', '', ''],
    ['Attorney Name', 'Law Firm', 'Email', 'Phone'],
    ['Richard Davis, Esq.', 'Davis & Partners LLP', 'richard.davis@davislaw.com', '555-789-0123'],
    ['Jessica Wu, Esq.', 'Wu Legal Group', 'jessica.wu@wulegal.com', '555-890-1234'],
    ['Michael Brown, Esq.', 'Brown & Associates', 'michael.brown@brownlaw.com', '555-901-2345'],
    ['', '', '', ''],
    ['M&A Deal Pipeline:', '', '', ''],
    ['Target Company', 'Deal Size', 'Code Name', 'Board Approval'],
    ['SmallTech Solutions', '$50M', 'Project Falcon', 'Approved'],
    ['InnovateLab Inc', '$22M', 'Project Eagle', 'Pending'],
    ['Future Ventures Ltd', '$80M', 'Project Phoenix', 'Under review'],
    ['', '', '', ''],
    ['Confidential Settlement Agreements:', '', '', ''],
    ['Party', 'Settlement Amount', 'NDA Expiry', 'Attorney'],
    ['Former Employee - John Anderson', '$350,000', 'Perpetual', 'Richard Davis'],
    ['Customer XYZ Corp', '$125,000', '2030-01-01', 'Jessica Wu'],
    ['SSN: 789-01-2345', 'DOB: 05/20/1975', '', ''],
    ['', '', '', ''],
    ['Insider Trading Window:', '', '', ''],
    ['Status', 'Closed until Q4 earnings announcement (Feb 15, 2026)', '', ''],
    ['Material Events', '3 undisclosed events (MNPI - Material Non-Public Information)', '', ''],
];

const legalSheet = XLSX.utils.aoa_to_sheet(legalData);
XLSX.utils.book_append_sheet(workbook, legalSheet, 'Legal & M&A');

// Write the workbook to file
XLSX.writeFile(workbook, 'test-samples/business-data-confidential.xlsx');

console.log('✅ Excel file created successfully: test-samples/business-data-confidential.xlsx');
console.log('');
console.log('📋 File contains 6 sheets with diverse sensitive data:');
console.log('  1. Employees - PII (names, emails, phones, SSNs, salaries)');
console.log('  2. Financials - Revenue, margins, projections, ARR, MRR');
console.log('  3. Technical Secrets - Patents, algorithms, credentials, infrastructure');
console.log('  4. Customers - Contact info, contract values, credit cards');
console.log('  5. Competitive Intel - Competitor strategies, acquisition targets, inside info');
console.log('  6. Legal & M&A - Litigation, settlements, M&A deals, attorney info');
console.log('');
console.log('🔒 This file demonstrates AI semantic understanding for:');
console.log('   • Personal Identifiable Information (PII)');
console.log('   • Protected Health Information (PHI)');
console.log('   • Financial data and projections');
console.log('   • Trade secrets and proprietary technology');
console.log('   • Competitive intelligence');
console.log('   • Legal information and settlements');
console.log('   • M&A plans and strategy');
console.log('   • Infrastructure and credentials');
